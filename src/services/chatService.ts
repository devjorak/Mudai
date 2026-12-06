import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  clampStr,
  db,
  handleFirestoreError,
  OperationType,
  sanitizeFirestoreId,
} from '../lib/firebase';
import {normalizeUsername, validateUsername} from './supportService';
import type {DmMessage, DmThread, FriendEntry, GlobalChatMessage} from '../types/reader';

// Strict Global Chat anti-spam & Spark free-tier send limits (1 message per person per UTC day)
export const CHAT_QUERY_LIMIT = 20;
export const DM_THREADS_LIMIT = 25;
export const FRIENDS_QUERY_LIMIT = 50;
export const CHAT_MAX_CHARS = 200;
export const CHAT_COOLDOWN_MS = 5000;
export const CHAT_MINUTE_LIMIT = 1;
export const CHAT_MINUTE_WINDOW_MS = 60_000;
export const CHAT_DAILY_MESSAGE_LIMIT = 1; // Strictly 1 message per person per UTC day

const DAILY_CHAT_QUOTA_KEY = 'mudai_daily_chat_quota_v2';
const BURST_CHAT_TIMESTAMPS_KEY = 'mudai_burst_chat_ts_v1';

export function getUtcTodayKey(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyGlobalMessageId(uid: string, now = new Date()): string {
  return sanitizeFirestoreId(`daily_${getUtcTodayKey(now)}_${uid}`);
}

export function getTimeUntilChatReset(now = new Date()): string {
  const nextUtcMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
  const diffMs = Math.max(60_000, nextUtcMidnightMs - now.getTime());
  const totalMins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours > 0) return `Resets in ${hours}h ${mins}m`;
  return `Resets in ${mins}m`;
}

export interface DailyChatQuota {
  dateKey: string;
  sent: number;
  limit: number;
  remaining: number;
  isReached: boolean;
}

export interface ChatBurstQuota {
  recentCount: number;
  limit: number;
  remaining: number;
  isLimited: boolean;
  retryAfterMs: number;
}

function readBurstTimestamps(now = Date.now()): number[] {
  try {
    const raw = localStorage.getItem(BURST_CHAT_TIMESTAMPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
      .filter((t) => now - t < CHAT_MINUTE_WINDOW_MS)
      .sort((a, b) => a - b);
  } catch {
    return [];
  }
}

export function getChatBurstQuota(now = Date.now()): ChatBurstQuota {
  const recent = readBurstTimestamps(now);
  const recentCount = recent.length;
  const isLimited = recentCount >= CHAT_MINUTE_LIMIT;
  const retryAfterMs =
    isLimited && recent.length > 0
      ? Math.max(0, CHAT_MINUTE_WINDOW_MS - (now - recent[0]))
      : 0;
  return {
    recentCount,
    limit: CHAT_MINUTE_LIMIT,
    remaining: Math.max(0, CHAT_MINUTE_LIMIT - recentCount),
    isLimited,
    retryAfterMs,
  };
}

export function recordChatBurstSend(now = Date.now()): ChatBurstQuota {
  const recent = [...readBurstTimestamps(now), now].slice(-CHAT_MINUTE_LIMIT);
  try {
    localStorage.setItem(BURST_CHAT_TIMESTAMPS_KEY, JSON.stringify(recent));
  } catch {
    // Ignore storage errors
  }
  return getChatBurstQuota(now);
}

export function getDailyChatQuota(uid?: string): DailyChatQuota {
  const today = getUtcTodayKey();
  const storageKey = uid ? `${DAILY_CHAT_QUOTA_KEY}_${uid}` : DAILY_CHAT_QUOTA_KEY;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as {dateKey?: string; sent?: number};
      if (parsed.dateKey === today && typeof parsed.sent === 'number') {
        const sent = Math.max(0, Math.min(CHAT_DAILY_MESSAGE_LIMIT, Math.floor(parsed.sent)));
        return {
          dateKey: today,
          sent,
          limit: CHAT_DAILY_MESSAGE_LIMIT,
          remaining: Math.max(0, CHAT_DAILY_MESSAGE_LIMIT - sent),
          isReached: sent >= CHAT_DAILY_MESSAGE_LIMIT,
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return {
    dateKey: today,
    sent: 0,
    limit: CHAT_DAILY_MESSAGE_LIMIT,
    remaining: CHAT_DAILY_MESSAGE_LIMIT,
    isReached: false,
  };
}

export function recordDailyChatSend(uid?: string): DailyChatQuota {
  const current = getDailyChatQuota(uid);
  const nextSent = Math.min(CHAT_DAILY_MESSAGE_LIMIT, current.sent + 1);
  const storageKey = uid ? `${DAILY_CHAT_QUOTA_KEY}_${uid}` : DAILY_CHAT_QUOTA_KEY;
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({dateKey: current.dateKey, sent: nextSent}),
    );
  } catch {
    // Ignore storage errors
  }
  return {
    dateKey: current.dateKey,
    sent: nextSent,
    limit: CHAT_DAILY_MESSAGE_LIMIT,
    remaining: Math.max(0, CHAT_DAILY_MESSAGE_LIMIT - nextSent),
    isReached: nextSent >= CHAT_DAILY_MESSAGE_LIMIT,
  };
}

/**
 * Checks Firestore directly (1 cheap getDoc read) to verify if this user already posted
 * their 1 Global Chat message for today (works across devices & cleared storage).
 */
export async function hasSentGlobalMessageToday(uid: string): Promise<boolean> {
  if (!uid) return false;
  const local = getDailyChatQuota(uid);
  if (local.isReached) return true;
  const messageId = getDailyGlobalMessageId(uid);
  try {
    const snap = await getDoc(doc(db, 'global_chat', messageId));
    if (snap.exists()) {
      recordDailyChatSend(uid);
      return true;
    }
    return false;
  } catch {
    return local.isReached;
  }
}

export function getDmRoomId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `${sorted[0]}_${sorted[1]}`;
}

function toEpochMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Date.now();
}

function generateMessageId(uid: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeFirestoreId(`msg_${Date.now()}_${uid.slice(0, 6)}_${rand}`);
}

/**
 * Look up a reader by their unique lowercase @username using 1 single Firestore getDoc read.
 */
export async function lookupUserByUsername(
  rawHandle: string,
): Promise<{ok: true; uid: string; username: string} | {ok: false; message: string}> {
  const validation = validateUsername(rawHandle);
  if (!validation.ok) {
    return {ok: false, message: validation.reason || 'Enter a valid 3–15 character @username.'};
  }
  const clean = validation.normalized;
  const path = `usernames/${clean}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    if (!snap.exists()) {
      return {ok: false, message: `No reader found with @${clean}.`};
    }
    const data = snap.data();
    const targetUid = typeof data.uid === 'string' ? data.uid : '';
    if (!targetUid) {
      return {ok: false, message: `Could not resolve @${clean}.`};
    }
    return {ok: true, uid: targetUid, username: clean};
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      // Logged
    }
    return {ok: false, message: 'Unable to look up username right now.'};
  }
}

/**
 * Subscribe to the signed-in user's friends list (owner-only, limit <= 50).
 */
export function subscribeFriends(
  uid: string,
  onFriends: (friends: FriendEntry[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'users', uid, 'friends'),
    where('uid', '==', uid),
    limit(FRIENDS_QUERY_LIMIT),
  );

  return onSnapshot(
    q,
    (snap) => {
      const list: FriendEntry[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            friendUid: String(data.friendUid || d.id),
            username: String(data.username || 'reader'),
            displayName: String(data.displayName || data.username || 'Reader'),
            addedAt: toEpochMs(data.createdAt || data.updatedAt),
          };
        })
        .sort((a, b) => b.addedAt - a.addedAt);
      onFriends(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/friends`);
      } catch {
        // Logged
      }
    },
  );
}

/**
 * Save a friend to users/{ownerUid}/friends/{friendUid}.
 */
export async function saveFriendEntry(params: {
  ownerUid: string;
  friendUid: string;
  username: string;
  displayName?: string;
}): Promise<FriendEntry> {
  const cleanHandle = normalizeUsername(params.username);
  const friendDocId = sanitizeFirestoreId(params.friendUid);
  const path = `users/${params.ownerUid}/friends/${friendDocId}`;
  const cleanDisplay = clampStr(params.displayName || `@${cleanHandle}`, 80, `@${cleanHandle}`);
  try {
    await setDoc(doc(db, 'users', params.ownerUid, 'friends', friendDocId), {
      uid: params.ownerUid,
      friendUid: friendDocId,
      username: cleanHandle,
      displayName: cleanDisplay,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      friendUid: friendDocId,
      username: cleanHandle,
      displayName: cleanDisplay,
      addedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteFriendEntry(ownerUid: string, friendUid: string): Promise<void> {
  const friendDocId = sanitizeFirestoreId(friendUid);
  const path = `users/${ownerUid}/friends/${friendDocId}`;
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'friends', friendDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Subscribe to the latest 20 Global Chat messages (strictly .limit(20) for Spark plan).
 * Only call while the Reader Chat drawer is open and user is authenticated.
 */
export function subscribeGlobalChat(
  onMessages: (messages: GlobalChatMessage[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'global_chat'),
    orderBy('createdAt', 'desc'),
    limit(CHAT_QUERY_LIMIT),
  );

  return onSnapshot(
    q,
    (snap) => {
      const items: GlobalChatMessage[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            senderId: String(data.senderId || ''),
            username: String(data.username || 'reader'),
            text: String(data.text || ''),
            isAdFree: Boolean(data.isAdFree),
            createdAt: toEpochMs(data.createdAt),
          };
        })
        .reverse();
      onMessages(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'global_chat');
      } catch {
        // Logged by handleFirestoreError
      }
    },
  );
}

export async function sendGlobalChatMessage(params: {
  senderId: string;
  username: string;
  text: string;
  isAdFree: boolean;
}): Promise<void> {
  const cleanText = clampStr(params.text, CHAT_MAX_CHARS);
  const cleanHandle = normalizeUsername(params.username);
  if (!cleanText || !cleanHandle) return;

  // Deterministic per-user per-UTC-day doc ID prevents sending more than 1 message/day
  // (Firestore rules disallow updates to global_chat documents).
  const messageId = getDailyGlobalMessageId(params.senderId);
  const docRef = doc(db, 'global_chat', messageId);
  const path = `global_chat/${messageId}`;
  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      recordDailyChatSend(params.senderId);
      throw new Error('DAILY_LIMIT_REACHED');
    }
    await setDoc(docRef, {
      senderId: params.senderId,
      username: cleanHandle,
      text: cleanText,
      isAdFree: Boolean(params.isAdFree),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'DAILY_LIMIT_REACHED') {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteGlobalChatMessage(messageId: string): Promise<void> {
  const path = `global_chat/${messageId}`;
  try {
    await deleteDoc(doc(db, 'global_chat', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Subscribe to the user's recent 1-on-1 DM threads (strictly .limit(25)).
 */
export function subscribeDmThreads(
  uid: string,
  onThreads: (threads: DmThread[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'dms'),
    where('participants', 'array-contains', uid),
    limit(DM_THREADS_LIMIT),
  );

  return onSnapshot(
    q,
    (snap) => {
      const threads: DmThread[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            roomId: d.id,
            participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
            participant1: String(data.participant1 || ''),
            participant2: String(data.participant2 || ''),
            participant1Name: String(data.participant1Name || 'reader'),
            participant2Name: String(data.participant2Name || 'reader'),
            lastMessage: String(data.lastMessage || ''),
            lastSenderId: String(data.lastSenderId || ''),
            updatedAt: toEpochMs(data.updatedAt),
          };
        })
        .sort((a, b) => b.updatedAt - a.updatedAt);
      onThreads(threads);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'dms');
      } catch {
        // Logged by handleFirestoreError
      }
    },
  );
}

/**
 * Subscribe to the latest 20 messages in a 1-on-1 DM room (strictly .limit(20)).
 */
export function subscribeDmMessages(
  roomId: string,
  onMessages: (messages: DmMessage[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'dms', roomId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(CHAT_QUERY_LIMIT),
  );

  return onSnapshot(
    q,
    (snap) => {
      const items: DmMessage[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            roomId: String(data.roomId || roomId),
            senderId: String(data.senderId || ''),
            recipientId: String(data.recipientId || ''),
            username: String(data.username || 'reader'),
            text: String(data.text || ''),
            createdAt: toEpochMs(data.createdAt),
          };
        })
        .reverse();
      onMessages(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, `dms/${roomId}/messages`);
      } catch {
        // Logged by handleFirestoreError
      }
    },
  );
}

export async function sendDirectMessage(params: {
  senderId: string;
  senderUsername: string;
  recipientId: string;
  recipientUsername: string;
  text: string;
}): Promise<string> {
  const cleanText = clampStr(params.text, CHAT_MAX_CHARS);
  const cleanSenderHandle = normalizeUsername(params.senderUsername);
  const cleanRecipientHandle = normalizeUsername(params.recipientUsername);
  if (!cleanText || !cleanSenderHandle || !cleanRecipientHandle) return '';
  if (params.senderId === params.recipientId) return '';

  const sortedUids = [params.senderId, params.recipientId].sort();
  const roomId = `${sortedUids[0]}_${sortedUids[1]}`;
  const isP1Sender = sortedUids[0] === params.senderId;
  const participant1Name = isP1Sender ? cleanSenderHandle : cleanRecipientHandle;
  const participant2Name = isP1Sender ? cleanRecipientHandle : cleanSenderHandle;

  const threadRef = doc(db, 'dms', roomId);
  const msgId = generateMessageId(params.senderId);
  const msgRef = doc(db, 'dms', roomId, 'messages', msgId);

  try {
    const existingThread = await getDoc(threadRef);
    const batch = writeBatch(db);

    if (existingThread.exists()) {
      batch.update(threadRef, {
        participant1Name,
        participant2Name,
        lastMessage: cleanText,
        lastSenderId: params.senderId,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(threadRef, {
        roomId,
        participants: sortedUids,
        participant1: sortedUids[0],
        participant2: sortedUids[1],
        participant1Name,
        participant2Name,
        lastMessage: cleanText,
        lastSenderId: params.senderId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(msgRef, {
      roomId,
      senderId: params.senderId,
      recipientId: params.recipientId,
      username: cleanSenderHandle,
      text: cleanText,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `dms/${roomId}/messages/${msgId}`);
  }
}

export async function deleteDirectMessage(roomId: string, messageId: string): Promise<void> {
  const path = `dms/${roomId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'dms', roomId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
