import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowLeft,
  AtSign,
  Cookie,
  Globe,
  Lock,
  MessageCircle,
  Plus,
  Send,
  Trash2,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {
  CHAT_COOLDOWN_MS,
  CHAT_DAILY_MESSAGE_LIMIT,
  CHAT_MAX_CHARS,
  CHAT_QUERY_LIMIT,
  deleteDirectMessage,
  deleteGlobalChatMessage,
  getDailyChatQuota,
  getDmRoomId,
  recordDailyChatSend,
  sendDirectMessage,
  sendGlobalChatMessage,
  subscribeDmMessages,
  subscribeDmThreads,
  subscribeGlobalChat,
  type DailyChatQuota,
} from '../services/chatService';
import {triggerFeedback} from '../services/feedbackService';
import {USERNAME_MAX_LENGTH} from '../services/supportService';
import type {DmMessage, DmThread, GlobalChatMessage} from '../types/reader';

interface ReaderChatDrawerProps {
  open: boolean;
  onClose: () => void;
  onRequestAuth: (forceUsername?: boolean) => void;
}

interface ActiveDmPeer {
  uid: string;
  username: string;
  roomId: string;
}

function formatMessageTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
  } catch {
    return '';
  }
}

function getBubbleInitials(username: string): string {
  const clean = username.replace(/^@/, '').trim();
  if (!clean) return '?';
  return clean.slice(0, 2).toUpperCase();
}

export const ReaderChatDrawer: React.FC<ReaderChatDrawerProps> = ({
  open,
  onClose,
  onRequestAuth,
}) => {
  const {user, profile, friends, addFriendByUsername, addFriendDirect, removeFriend, notify} =
    useApp();

  const [tab, setTab] = useState<'global' | 'dms'>('global');
  const [globalMessages, setGlobalMessages] = useState<GlobalChatMessage[]>([]);
  const [dmThreads, setDmThreads] = useState<DmThread[]>([]);
  const [activePeer, setActivePeer] = useState<ActiveDmPeer | null>(null);
  const [dmMessages, setDmMessages] = useState<DmMessage[]>([]);

  // Add Friend by @username state
  const [showAddFriendBar, setShowAddFriendBar] = useState(false);
  const [friendHandleInput, setFriendHandleInput] = useState('');
  const [addingFriend, setAddingFriend] = useState(false);
  const [addFriendFeedback, setAddFriendFeedback] = useState('');

  // Composer + Spark-plan rate limiting state
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [cooldownLeftMs, setCooldownLeftMs] = useState(0);
  const [dailyQuota, setDailyQuota] = useState<DailyChatQuota>(() => getDailyChatQuota());
  const lastSentAtRef = useRef<number>(0);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const canChat = Boolean(user && profile.username);
  const friendUidSet = useMemo(() => new Set(friends.map((f) => f.friendUid)), [friends]);

  const drawerMountedRef = useRef(false);

  // Refresh daily quota & trigger soft liquid pop audio when drawer opens/closes
  useEffect(() => {
    if (open) {
      setDailyQuota(getDailyChatQuota());
    }
    if (!drawerMountedRef.current) {
      drawerMountedRef.current = true;
      return;
    }
    triggerFeedback(open ? 'suckOpen' : 'suckClose');
  }, [open]);

  // Attach Global Chat real-time listener ONLY when drawer is open, user is authenticated, AND on Global tab
  useEffect(() => {
    if (!open || !user || tab !== 'global') return;
    const unsub = subscribeGlobalChat(
      (msgs) => setGlobalMessages(msgs),
      () => notify('Unable to load Global Chat right now.', 'error'),
    );
    return () => unsub();
  }, [open, user, tab, notify]);

  // Attach user's 1-on-1 DM threads list ONLY when drawer is open & on DMs tab
  useEffect(() => {
    if (!open || !user || tab !== 'dms') return;
    const unsub = subscribeDmThreads(
      user.uid,
      (threads) => setDmThreads(threads),
      () => {},
    );
    return () => unsub();
  }, [open, user, tab]);

  // Attach active 1-on-1 DM messages ONLY when a specific DM peer is selected
  useEffect(() => {
    if (!open || !user || tab !== 'dms' || !activePeer) {
      setDmMessages([]);
      return;
    }
    const unsub = subscribeDmMessages(
      activePeer.roomId,
      (msgs) => setDmMessages(msgs),
      () => notify('Unable to load private messages.', 'error'),
    );
    return () => unsub();
  }, [open, user, tab, activePeer, notify]);

  // Auto-scroll to latest message
  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'});
  }, [open, tab, globalMessages.length, dmMessages.length, activePeer?.roomId]);

  // 5-second cooldown countdown timer (protects Firebase Spark free tier)
  useEffect(() => {
    if (cooldownLeftMs <= 0) return;
    const timer = window.setInterval(() => {
      const rem = Math.max(0, CHAT_COOLDOWN_MS - (Date.now() - lastSentAtRef.current));
      setCooldownLeftMs(rem);
      if (rem <= 0) window.clearInterval(timer);
    }, 150);
    return () => window.clearInterval(timer);
  }, [cooldownLeftMs]);

  const openDirectMessageWith = (targetUid: string, targetUsername: string) => {
    if (!user) {
      onRequestAuth(false);
      return;
    }
    if (!profile.username) {
      onRequestAuth(true);
      return;
    }
    if (targetUid === user.uid) {
      notify('You cannot start a DM with yourself.', 'neutral');
      return;
    }
    const roomId = getDmRoomId(user.uid, targetUid);
    setActivePeer({uid: targetUid, username: targetUsername, roomId});
    setTab('dms');
  };

  const handleAddFriendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddFriendFeedback('');
    const raw = friendHandleInput.trim();
    if (!raw) return;

    setAddingFriend(true);
    try {
      const res = await addFriendByUsername(raw);
      if (!res.ok) {
        setAddFriendFeedback(res.message);
        return;
      }
      setFriendHandleInput('');
      setShowAddFriendBar(false);
      if (res.friend && user) {
        openDirectMessageWith(res.friend.friendUid, res.friend.username);
      }
    } finally {
      setAddingFriend(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequestAuth(false);
      return;
    }
    if (!profile.username) {
      onRequestAuth(true);
      return;
    }

    const freshQuota = getDailyChatQuota();
    setDailyQuota(freshQuota);
    if (freshQuota.isReached) {
      notify(
        `Daily chat limit (${CHAT_DAILY_MESSAGE_LIMIT}/${CHAT_DAILY_MESSAGE_LIMIT}) reached — resets tomorrow.`,
        'neutral',
      );
      return;
    }

    const clean = draft.trim().slice(0, CHAT_MAX_CHARS);
    if (!clean) return;

    const sinceLast = Date.now() - lastSentAtRef.current;
    if (sinceLast < CHAT_COOLDOWN_MS) {
      setCooldownLeftMs(CHAT_COOLDOWN_MS - sinceLast);
      return;
    }

    setSending(true);
    lastSentAtRef.current = Date.now();
    setCooldownLeftMs(CHAT_COOLDOWN_MS);
    setDraft('');

    try {
      if (tab === 'global') {
        await sendGlobalChatMessage({
          senderId: user.uid,
          username: profile.username,
          text: clean,
          isAdFree: Boolean(profile.isAdFree || profile.cookieSupporter),
        });
      } else if (activePeer) {
        await sendDirectMessage({
          senderId: user.uid,
          senderUsername: profile.username,
          recipientId: activePeer.uid,
          recipientUsername: activePeer.username,
          text: clean,
        });
      }
      setDailyQuota(recordDailyChatSend());
    } catch {
      setDraft(clean);
      notify('Message could not be sent. Please try again.', 'error');
    } finally {
      setSending(false);
    }
  };

  const remainingChars = CHAT_MAX_CHARS - draft.length;
  const cooldownSecLabel = useMemo(
    () => (cooldownLeftMs > 0 ? `${Math.ceil(cooldownLeftMs / 1000)}s` : ''),
    [cooldownLeftMs],
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.aside
            initial={{x: '100%'}}
            animate={{x: 0}}
            exit={{x: '100%'}}
            transition={{type: 'spring', stiffness: 420, damping: 38}}
            onClick={(e) => e.stopPropagation()}
            aria-label="Reader Chat"
            className="liquid-glass-modal flex h-full w-full max-w-md flex-col border-l border-white/14"
          >
            {/* Top Drawer Header */}
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5 pt-safe">
              <div className="flex items-center gap-2 min-w-0">
                {tab === 'dms' && activePeer ? (
                  <button
                    type="button"
                    onClick={() => setActivePeer(null)}
                    aria-label="Back to messages list"
                    className="flex min-h-[38px] min-w-[38px] -ml-1 items-center justify-center rounded-xl text-[#D4D4D8] hover:bg-white/[0.08] hover:text-white"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                ) : (
                  <MessageCircle className="h-4 w-4 text-[#E4E4E7] shrink-0" />
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[#F4F4F5]">
                    {tab === 'dms' && activePeer ? `@${activePeer.username}` : 'Reader Chat'}
                  </h2>
                  <p className="truncate font-mono text-[10px] text-[#71717A]">
                    {tab === 'global'
                      ? `Global Lounge · Latest ${CHAT_QUERY_LIMIT} · Tap @name to DM`
                      : activePeer
                        ? `Private 1-on-1 DM · Latest ${CHAT_QUERY_LIMIT}`
                        : `Friends (${friends.length}) & Direct Messages`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {canChat && tab === 'dms' && activePeer && !friendUidSet.has(activePeer.uid) && (
                  <button
                    type="button"
                    onClick={() => void addFriendDirect(activePeer.uid, activePeer.username)}
                    title={`Add @${activePeer.username} as friend`}
                    className="liquid-glass-subtle inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold text-[#E4E4E7] hover:bg-white/[0.1]"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Reader Chat"
                  className="flex min-h-[40px] min-w-[40px] -mr-1 items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Global vs Direct Messages Switcher */}
            <div className="px-4 py-2.5 border-b border-white/8">
              <div className="liquid-glass-subtle grid grid-cols-2 rounded-2xl p-1">
                <button
                  type="button"
                  onClick={() => setTab('global')}
                  className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all ${
                    tab === 'global'
                      ? 'liquid-glass-accent text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>Global Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('dms')}
                  className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all ${
                    tab === 'dms'
                      ? 'liquid-glass-accent text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Direct Messages</span>
                  {friends.length + dmThreads.length > 0 && (
                    <span className="font-mono text-[10px] text-[#D4D4D8] tabular-nums">
                      ({Math.max(friends.length, dmThreads.length)})
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Messenger-Style Friends Bubble Heads Strip at Top of Direct Messages */}
            {canChat && tab === 'dms' && (
              <div className="border-b border-white/8 px-4 py-3 space-y-2.5">
                <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-0.5">
                  {/* + Add Friend Bubble Head */}
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddFriendBar((v) => !v);
                      setAddFriendFeedback('');
                    }}
                    className="flex shrink-0 flex-col items-center gap-1.5 group"
                  >
                    <span
                      className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
                        showAddFriendBar
                          ? 'liquid-glass-accent border-white/45 text-white'
                          : 'liquid-glass-subtle border-dashed border-white/25 text-[#D4D4D8] group-hover:border-white/45 group-hover:text-white'
                      }`}
                    >
                      <Plus className="h-5 w-5" />
                    </span>
                    <span className="max-w-[58px] truncate text-[10px] font-medium text-[#A1A1AA] group-hover:text-white">
                      Add
                    </span>
                  </button>

                  {/* Added Friends Bubble Heads */}
                  {friends.map((friend) => {
                    const isSelected = activePeer?.uid === friend.friendUid;
                    return (
                      <div
                        key={friend.friendUid}
                        className="relative flex shrink-0 flex-col items-center gap-1.5 group"
                      >
                        <button
                          type="button"
                          onClick={() => openDirectMessageWith(friend.friendUid, friend.username)}
                          title={`Chat with @${friend.username}`}
                          className={`relative flex h-12 w-12 items-center justify-center rounded-full font-mono text-xs font-bold transition-all ${
                            isSelected
                              ? 'liquid-glass-accent ring-2 ring-white/75 ring-offset-2 ring-offset-[#0A0A0C] text-white'
                              : 'liquid-glass-subtle border-white/20 text-[#F4F4F5] hover:border-white/45'
                          }`}
                        >
                          <span>{getBubbleInitials(friend.username)}</span>
                          <span
                            aria-hidden="true"
                            className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0A0A0C] bg-white/85"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeFriend(friend.friendUid)}
                          aria-label={`Remove @${friend.username}`}
                          title="Remove friend"
                          className="absolute -top-1 -right-1 hidden group-hover:flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 border border-white/25 text-[#A1A1AA] hover:text-white"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                        <span
                          className={`max-w-[60px] truncate font-mono text-[10px] ${
                            isSelected ? 'text-white font-semibold' : 'text-[#A1A1AA]'
                          }`}
                        >
                          @{friend.username}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Inline Add Friend by @username Input (auto-expanded if 0 friends or toggled via + bubble) */}
                {(showAddFriendBar || (friends.length === 0 && !activePeer)) && (
                  <form onSubmit={(e) => void handleAddFriendSubmit(e)} className="space-y-1.5 pt-0.5">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-[#71717A]">
                          @
                        </span>
                        <input
                          type="text"
                          maxLength={USERNAME_MAX_LENGTH}
                          value={friendHandleInput}
                          onChange={(e) => {
                            setFriendHandleInput(
                              e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9_]/g, '')
                                .slice(0, USERNAME_MAX_LENGTH),
                            );
                            setAddFriendFeedback('');
                          }}
                          placeholder="Enter friend's username..."
                          className="liquid-glass-subtle min-h-[38px] w-full rounded-xl pl-7 pr-3 font-mono text-xs text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={addingFriend || friendHandleInput.length < 3}
                        className="liquid-glass-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white disabled:opacity-45 shrink-0"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>{addingFriend ? '...' : 'Add'}</span>
                      </button>
                    </div>
                    {addFriendFeedback && (
                      <p className="px-1 text-[11px] text-[#E4E4E7]">{addFriendFeedback}</p>
                    )}
                  </form>
                )}
              </div>
            )}

            {/* Body */}
            {!user ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center space-y-4">
                <div className="liquid-glass-subtle flex h-12 w-12 items-center justify-center rounded-2xl text-[#D4D4D8]">
                  <UserRound className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#F4F4F5]">Sign in to join Reader Chat</p>
                  <p className="text-xs text-[#A1A1AA] leading-relaxed max-w-xs">
                    Sign in with Google, Apple, Email, or Guest to add friends by @username and
                    chat with fellow readers.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRequestAuth(false)}
                  className="liquid-glass-accent min-h-[42px] rounded-xl px-5 text-xs font-semibold text-white"
                >
                  Sign In / Sign Up
                </button>
              </div>
            ) : !profile.username ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center space-y-4">
                <div className="liquid-glass-subtle flex h-12 w-12 items-center justify-center rounded-2xl text-[#D4D4D8]">
                  <AtSign className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#F4F4F5]">Set your @username first</p>
                  <p className="text-xs text-[#A1A1AA] leading-relaxed max-w-xs">
                    Choose a unique 3–15 character handle so friends can find you and message you.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRequestAuth(true)}
                  className="liquid-glass-accent min-h-[42px] rounded-xl px-5 text-xs font-semibold text-white"
                >
                  Set Display Name &amp; @username
                </button>
              </div>
            ) : tab === 'global' ? (
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
                {globalMessages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#71717A]">
                    Quiet in the lounge right now. Say hello to start the conversation.
                  </p>
                ) : (
                  globalMessages.map((msg) => {
                    const isMine = msg.senderId === user.uid;
                    const isFriend = friendUidSet.has(msg.senderId);
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-1.5 px-1 mb-1">
                          {isMine ? (
                            <span className="font-mono text-[11px] font-semibold liquid-text-shimmer-silver">
                              @{msg.username}
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openDirectMessageWith(msg.senderId, msg.username)}
                                title={`Start private 1-on-1 DM with @${msg.username}`}
                                className="font-mono text-[11px] font-semibold liquid-text-shimmer-silver underline-offset-2 hover:underline transition-colors"
                              >
                                @{msg.username}
                              </button>
                              {!isFriend && (
                                <button
                                  type="button"
                                  onClick={() => void addFriendDirect(msg.senderId, msg.username)}
                                  title={`Add @${msg.username} as friend`}
                                  aria-label={`Add @${msg.username} as friend`}
                                  className="p-0.5 text-[#71717A] hover:text-white transition-colors"
                                >
                                  <UserPlus className="h-3 w-3" />
                                </button>
                              )}
                            </>
                          )}
                          {msg.isAdFree && (
                            <span
                              title="Cookie Supporter"
                              className="inline-flex items-center gap-0.5 font-mono text-[9px] font-semibold"
                            >
                              <Cookie className="h-2.5 w-2.5 text-amber-400 liquid-icon-glow-gold" />
                              <span className="liquid-text-shimmer-gold">Cookie</span>
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                            {formatMessageTime(msg.createdAt)}
                          </span>
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => void deleteGlobalChatMessage(msg.id)}
                              aria-label="Delete message"
                              className="p-0.5 text-[#71717A] hover:text-white transition-colors"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                            isMine
                              ? 'liquid-glass-accent text-white rounded-tr-sm'
                              : 'liquid-glass-subtle text-[#E4E4E7] rounded-tl-sm'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={listEndRef} />
              </div>
            ) : !activePeer ? (
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
                {dmThreads.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <p className="text-xs font-medium text-[#D4D4D8]">
                      {friends.length === 0
                        ? 'Add your first friend above'
                        : 'Tap any friend bubble head above to chat'}
                    </p>
                    <p className="text-[11px] text-[#71717A] max-w-xs mx-auto leading-relaxed">
                      Enter a reader&apos;s <span className="font-mono text-[#D4D4D8]">@username</span>{' '}
                      above or tap someone&apos;s handle in Global Chat to start a private DM.
                    </p>
                  </div>
                ) : (
                  dmThreads.map((thread) => {
                    const isP1Me = thread.participant1 === user.uid;
                    const peerUid = isP1Me ? thread.participant2 : thread.participant1;
                    const peerName = isP1Me ? thread.participant2Name : thread.participant1Name;
                    return (
                      <button
                        key={thread.roomId}
                        type="button"
                        onClick={() =>
                          setActivePeer({
                            uid: peerUid,
                            username: peerName,
                            roomId: thread.roomId,
                          })
                        }
                        className="liquid-glass-subtle flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left hover:bg-white/[0.08] transition-colors"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] font-mono text-xs font-bold text-[#F4F4F5]">
                          {getBubbleInitials(peerName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-mono text-xs font-semibold text-[#F4F4F5] truncate">
                            @{peerName}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#A1A1AA]">
                            {thread.lastSenderId === user.uid ? 'You: ' : ''}
                            {thread.lastMessage}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-[#71717A] tabular-nums">
                          {formatMessageTime(thread.updatedAt)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
                {dmMessages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#71717A]">
                    Private chat with{' '}
                    <span className="font-mono text-[#D4D4D8]">@{activePeer.username}</span>. Send a
                    message below.
                  </p>
                ) : (
                  dmMessages.map((msg) => {
                    const isMine = msg.senderId === user.uid;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-1.5 px-1 mb-1">
                          <span className="font-mono text-[10px] text-[#A1A1AA]">
                            @{msg.username}
                          </span>
                          <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                            {formatMessageTime(msg.createdAt)}
                          </span>
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => void deleteDirectMessage(activePeer.roomId, msg.id)}
                              aria-label="Delete direct message"
                              className="p-0.5 text-[#71717A] hover:text-white transition-colors"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                            isMine
                              ? 'liquid-glass-accent text-white rounded-tr-sm'
                              : 'liquid-glass-subtle text-[#E4E4E7] rounded-tl-sm'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={listEndRef} />
              </div>
            )}

            {/* Composer with Spark-Plan Rate Limiting */}
            {canChat && (tab === 'global' || activePeer) && (
              <form
                onSubmit={(e) => void handleSend(e)}
                className="border-t border-white/10 px-4 py-3 pb-safe space-y-2"
              >
                {dailyQuota.isReached ? (
                  <div className="liquid-glass-subtle rounded-xl px-3.5 py-2.5 text-center text-xs text-[#D4D4D8]">
                    Daily chat limit ({CHAT_DAILY_MESSAGE_LIMIT}/{CHAT_DAILY_MESSAGE_LIMIT}) reached
                    to keep Mudai free. Resets tomorrow!
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={CHAT_MAX_CHARS}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value.slice(0, CHAT_MAX_CHARS))}
                      placeholder={
                        tab === 'global'
                          ? `Message Global Chat as @${profile.username}...`
                          : `Message @${activePeer?.username}...`
                      }
                      className="liquid-glass-subtle min-h-[44px] flex-1 rounded-xl px-3.5 text-xs text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sending || !draft.trim() || cooldownLeftMs > 0}
                      aria-label="Send message"
                      className="liquid-glass-accent flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-3 text-xs font-semibold text-white disabled:opacity-45 transition-all"
                    >
                      {cooldownSecLabel ? (
                        <span className="font-mono text-[11px] tabular-nums">
                          {cooldownSecLabel}
                        </span>
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between px-1 font-mono text-[10px] text-[#71717A] tabular-nums">
                  <span>
                    5s cooldown · {dailyQuota.remaining}/{dailyQuota.limit} left today · latest{' '}
                    {CHAT_QUERY_LIMIT}
                  </span>
                  <span className={remainingChars <= 20 ? 'text-[#E4E4E7]' : ''}>
                    {draft.length}/{CHAT_MAX_CHARS}
                  </span>
                </div>
              </form>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
