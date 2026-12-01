import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowLeft,
  AtSign,
  Clock,
  Cookie,
  Globe,
  Lock,
  MessageCircle,
  Plus,
  Send,
  ShieldAlert,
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
  CHAT_MINUTE_LIMIT,
  CHAT_QUERY_LIMIT,
  deleteDirectMessage,
  deleteGlobalChatMessage,
  getChatBurstQuota,
  getDailyChatQuota,
  getDmRoomId,
  getTimeUntilChatReset,
  recordChatBurstSend,
  recordDailyChatSend,
  sendDirectMessage,
  sendGlobalChatMessage,
  subscribeDmMessages,
  subscribeDmThreads,
  subscribeGlobalChat,
  type ChatBurstQuota,
  type DailyChatQuota,
} from '../services/chatService';
import {triggerFeedback} from '../services/feedbackService';
import {MAC_BACKDROP_TRANSITION} from '../services/macMotion';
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

const EASE_FLOW = [0.22, 1, 0.36, 1] as const;
const SPRING_DRAWER = {type: 'spring' as const, stiffness: 340, damping: 32, mass: 0.84};
const SPRING_TAB = {type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.78};
const SPRING_MSG = {type: 'spring' as const, stiffness: 430, damping: 32, mass: 0.74};
const SPRING_BUBBLE = {type: 'spring' as const, stiffness: 460, damping: 28};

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

  // Composer + anti-spam / Spark-plan send-limit state
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [cooldownLeftMs, setCooldownLeftMs] = useState(0);
  const [dailyQuota, setDailyQuota] = useState<DailyChatQuota>(() => getDailyChatQuota());
  const [burstQuota, setBurstQuota] = useState<ChatBurstQuota>(() => getChatBurstQuota());
  const lastSentAtRef = useRef<number>(0);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const canChat = Boolean(user && profile.username);
  const friendUidSet = useMemo(() => new Set(friends.map((f) => f.friendUid)), [friends]);
  const drawerMountedRef = useRef(false);

  // Refresh quotas & trigger soft Apple glass audio when drawer opens/closes
  useEffect(() => {
    if (open) {
      setDailyQuota(getDailyChatQuota());
      setBurstQuota(getChatBurstQuota());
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

  // Live countdown ticker for both 5s cooldown and 5-messages/minute burst window
  useEffect(() => {
    if (cooldownLeftMs <= 0 && !burstQuota.isLimited) return;
    const timer = window.setInterval(() => {
      const rem = Math.max(0, CHAT_COOLDOWN_MS - (Date.now() - lastSentAtRef.current));
      setCooldownLeftMs(rem);
      const nextBurst = getChatBurstQuota();
      setBurstQuota(nextBurst);
      if (rem <= 0 && !nextBurst.isLimited) {
        window.clearInterval(timer);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [cooldownLeftMs, burstQuota.isLimited]);

  const handleSwitchTab = (next: 'global' | 'dms') => {
    if (tab !== next) {
      triggerFeedback('pop');
      setTab(next);
    }
  };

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
    triggerFeedback('pop');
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
      triggerFeedback('pop');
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
        `Daily limit (${CHAT_DAILY_MESSAGE_LIMIT}/${CHAT_DAILY_MESSAGE_LIMIT}) reached. ${getTimeUntilChatReset()}.`,
        'neutral',
      );
      return;
    }

    const freshBurst = getChatBurstQuota();
    setBurstQuota(freshBurst);
    if (freshBurst.isLimited) {
      const waitSec = Math.max(1, Math.ceil(freshBurst.retryAfterMs / 1000));
      notify(
        `Slow down — max ${CHAT_MINUTE_LIMIT} messages per minute (${waitSec}s left).`,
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
    triggerFeedback('pop');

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
      setBurstQuota(recordChatBurstSend());
    } catch {
      setDraft(clean);
      notify('Message could not be sent. Please try again.', 'error');
    } finally {
      setSending(false);
    }
  };

  const remainingChars = CHAT_MAX_CHARS - draft.length;
  const activeWaitMs = Math.max(cooldownLeftMs, burstQuota.isLimited ? burstQuota.retryAfterMs : 0);
  const waitSecLabel = useMemo(
    () => (activeWaitMs > 0 ? `${Math.ceil(activeWaitMs / 1000)}s` : ''),
    [activeWaitMs],
  );
  const remainingPct = Math.max(
    0,
    Math.min(100, (dailyQuota.remaining / Math.max(1, dailyQuota.limit)) * 100),
  );
  const viewKey = !user
    ? 'signed-out'
    : !profile.username
      ? 'no-handle'
      : tab === 'global'
        ? 'global'
        : activePeer
          ? `dm-${activePeer.roomId}`
          : 'dm-list';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={MAC_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex justify-end bg-black/68 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.aside
            initial={{x: '100%', opacity: 0.72, filter: 'blur(6px)'}}
            animate={{x: 0, opacity: 1, filter: 'blur(0px)'}}
            exit={{
              x: '100%',
              opacity: 0.65,
              filter: 'blur(6px)',
              transition: {duration: 0.24, ease: [0.32, 0.72, 0, 1]},
            }}
            transition={SPRING_DRAWER}
            onClick={(e) => e.stopPropagation()}
            aria-label="Reader Chat"
            className="liquid-glass-modal flex h-full w-full max-w-md flex-col border-l border-white/14 shadow-[-24px_0_70px_rgba(0,0,0,0.75)]"
          >
            {/* Top Drawer Header */}
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5 pt-safe">
              <div className="flex items-center gap-2.5 min-w-0">
                {tab === 'dms' && activePeer ? (
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.9}}
                    onClick={() => {
                      triggerFeedback('pop');
                      setActivePeer(null);
                    }}
                    aria-label="Back to messages list"
                    className="flex min-h-[38px] min-w-[38px] -ml-1 items-center justify-center rounded-xl text-[#D4D4D8] hover:bg-white/[0.08] hover:text-white transition-colors"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </motion.button>
                ) : (
                  <span className="liquid-glass-subtle flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#F4F4F5]">
                    <MessageCircle className="h-4 w-4" />
                  </span>
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold tracking-tight text-[#F4F4F5]">
                    {tab === 'dms' && activePeer ? (
                      <span className="font-mono liquid-text-shimmer-silver-soft">
                        @{activePeer.username}
                      </span>
                    ) : (
                      'Reader Chat'
                    )}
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
                  <motion.button
                    type="button"
                    whileHover={{scale: 1.03}}
                    whileTap={{scale: 0.94}}
                    onClick={() => {
                      triggerFeedback('pop');
                      void addFriendDirect(activePeer.uid, activePeer.username);
                    }}
                    title={`Add @${activePeer.username} as friend`}
                    className="liquid-glass-subtle inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold text-[#E4E4E7] hover:bg-white/[0.1]"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </motion.button>
                )}
                <motion.button
                  type="button"
                  whileHover={{scale: 1.06}}
                  whileTap={{scale: 0.9}}
                  onClick={onClose}
                  aria-label="Close Reader Chat"
                  className="flex min-h-[40px] min-w-[40px] -mr-1 items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white transition-colors"
                >
                  <X className="h-5 w-5" />
                </motion.button>
              </div>
            </div>

            {/* Gliding 3D Liquid Glass Global vs Direct Messages Switcher */}
            <div className="px-4 py-2.5 border-b border-white/8">
              <div className="liquid-segment-track grid grid-cols-2 gap-0.5 rounded-full p-[3px]">
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={() => handleSwitchTab('global')}
                  className={`relative inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors ${
                    tab === 'global' ? 'text-white' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  {tab === 'global' && (
                    <motion.span
                      layoutId="chat-tab-glow"
                      transition={SPRING_TAB}
                      className="liquid-segment-thumb inset-0 rounded-full"
                    />
                  )}
                  <span
                    className={`relative z-10 inline-flex items-center gap-1.5 ${
                      tab === 'global' ? 'liquid-segment-label-active' : ''
                    }`}
                  >
                    <Globe
                      className={`h-3.5 w-3.5 ${tab === 'global' ? 'liquid-nav-icon-glow' : ''}`}
                    />
                    <span>Global Chat</span>
                  </span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={() => handleSwitchTab('dms')}
                  className={`relative inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors ${
                    tab === 'dms' ? 'text-white' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  {tab === 'dms' && (
                    <motion.span
                      layoutId="chat-tab-glow"
                      transition={SPRING_TAB}
                      className="liquid-segment-thumb inset-0 rounded-full"
                    />
                  )}
                  <span
                    className={`relative z-10 inline-flex items-center gap-1.5 ${
                      tab === 'dms' ? 'liquid-segment-label-active' : ''
                    }`}
                  >
                    <Lock
                      className={`h-3.5 w-3.5 ${tab === 'dms' ? 'liquid-nav-icon-glow' : ''}`}
                    />
                    <span>Direct Messages</span>
                    {friends.length + dmThreads.length > 0 && (
                      <span className="font-mono text-[10px] text-[#D4D4D8] tabular-nums">
                        ({Math.max(friends.length, dmThreads.length)})
                      </span>
                    )}
                  </span>
                </motion.button>
              </div>
            </div>

            {/* Messenger-Style Friends Bubble Heads Strip at Top of Direct Messages */}
            <AnimatePresence initial={false}>
              {canChat && tab === 'dms' && (
                <motion.div
                  key="friends-strip"
                  initial={{opacity: 0, height: 0}}
                  animate={{opacity: 1, height: 'auto'}}
                  exit={{opacity: 0, height: 0}}
                  transition={{duration: 0.24, ease: EASE_FLOW}}
                  className="overflow-hidden border-b border-white/8"
                >
                  <div className="px-4 py-3 space-y-2.5">
                    <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-0.5 pt-0.5">
                      {/* + Add Friend Bubble Head */}
                      <motion.button
                        type="button"
                        whileHover={{scale: 1.07, y: -1.5}}
                        whileTap={{scale: 0.93}}
                        transition={SPRING_BUBBLE}
                        onClick={() => {
                          triggerFeedback('pop');
                          setShowAddFriendBar((v) => !v);
                          setAddFriendFeedback('');
                        }}
                        className="flex shrink-0 flex-col items-center gap-1.5 group"
                      >
                        <span
                          className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
                            showAddFriendBar
                              ? 'liquid-glass-accent border-white/45 text-white shadow-[0_0_18px_rgba(255,255,255,0.2)]'
                              : 'liquid-glass-subtle border-dashed border-white/25 text-[#D4D4D8] group-hover:border-white/45 group-hover:text-white'
                          }`}
                        >
                          <Plus
                            className={`h-5 w-5 transition-transform duration-200 ${
                              showAddFriendBar ? 'rotate-45' : ''
                            }`}
                          />
                        </span>
                        <span className="max-w-[58px] truncate text-[10px] font-medium text-[#A1A1AA] group-hover:text-white">
                          Add
                        </span>
                      </motion.button>

                      {/* Added Friends Bubble Heads */}
                      {friends.map((friend) => {
                        const isSelected = activePeer?.uid === friend.friendUid;
                        return (
                          <div
                            key={friend.friendUid}
                            className="relative flex shrink-0 flex-col items-center gap-1.5 group liquid-hover-group"
                          >
                            <motion.button
                              type="button"
                              whileHover={{scale: 1.07, y: -1.5}}
                              whileTap={{scale: 0.93}}
                              transition={SPRING_BUBBLE}
                              onClick={() =>
                                openDirectMessageWith(friend.friendUid, friend.username)
                              }
                              title={`Chat with @${friend.username}`}
                              className={`relative flex h-12 w-12 items-center justify-center rounded-full font-mono text-xs font-bold transition-all ${
                                isSelected
                                  ? 'liquid-glass-accent ring-2 ring-white/75 ring-offset-2 ring-offset-[#0A0A0C] text-white shadow-[0_0_20px_rgba(255,255,255,0.2)]'
                                  : 'liquid-glass-subtle border-white/20 text-[#F4F4F5] hover:border-white/45'
                              }`}
                            >
                              <span>{getBubbleInitials(friend.username)}</span>
                              <span
                                aria-hidden="true"
                                className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0A0A0C] bg-white/85"
                              />
                            </motion.button>
                            <button
                              type="button"
                              onClick={() => void removeFriend(friend.friendUid)}
                              aria-label={`Remove @${friend.username}`}
                              title="Remove friend"
                              className="absolute -top-1 -right-1 hidden group-hover:flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 border border-white/25 text-[#A1A1AA] hover:text-white transition-colors"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                            <span
                              className={`max-w-[60px] truncate font-mono text-[10px] liquid-hover-glow ${
                                isSelected ? 'text-white font-semibold' : 'text-[#A1A1AA]'
                              }`}
                            >
                              @{friend.username}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Inline Add Friend by @username Input */}
                    <AnimatePresence initial={false}>
                      {(showAddFriendBar || (friends.length === 0 && !activePeer)) && (
                        <motion.form
                          key="add-friend-form"
                          initial={{opacity: 0, y: -6, height: 0}}
                          animate={{opacity: 1, y: 0, height: 'auto'}}
                          exit={{opacity: 0, y: -6, height: 0}}
                          transition={{duration: 0.2, ease: EASE_FLOW}}
                          onSubmit={(e) => void handleAddFriendSubmit(e)}
                          className="overflow-hidden space-y-1.5 pt-0.5"
                        >
                          <div className="flex items-center gap-2">
                            <div className="liquid-search-bar relative flex-1 rounded-2xl">
                              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-[#71717A]">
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
                                className="min-h-[38px] w-full rounded-2xl bg-transparent pl-8 pr-3 font-mono text-xs text-[#F4F4F5] placeholder-[#71717A] focus:outline-none"
                              />
                            </div>
                            <motion.button
                              type="submit"
                              whileHover={{scale: 1.03}}
                              whileTap={{scale: 0.94}}
                              disabled={addingFriend || friendHandleInput.length < 3}
                              className="liquid-glass-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-2xl px-3.5 text-xs font-semibold text-white disabled:opacity-45 shrink-0"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span>{addingFriend ? '...' : 'Add'}</span>
                            </motion.button>
                          </div>
                          {addFriendFeedback && (
                            <p className="px-1 text-[11px] text-[#E4E4E7]">{addFriendFeedback}</p>
                          )}
                        </motion.form>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Body with Smooth View Crossfade */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={viewKey}
                initial={{opacity: 0, y: 7, filter: 'blur(3px)'}}
                animate={{opacity: 1, y: 0, filter: 'blur(0px)'}}
                exit={{opacity: 0, y: -5, filter: 'blur(2px)'}}
                transition={{duration: 0.2, ease: EASE_FLOW}}
                className="flex flex-1 min-h-0 flex-col"
              >
                {!user ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-6 text-center space-y-4">
                    <div className="liquid-glass-subtle flex h-12 w-12 items-center justify-center rounded-2xl text-[#D4D4D8]">
                      <UserRound className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[#F4F4F5]">
                        Sign in to join Reader Chat
                      </p>
                      <p className="text-xs text-[#A1A1AA] leading-relaxed max-w-xs">
                        Sign in with Google, Apple, Email, or Guest to add friends by @username and
                        chat with fellow readers.
                      </p>
                    </div>
                    <motion.button
                      type="button"
                      whileHover={{scale: 1.02}}
                      whileTap={{scale: 0.96}}
                      onClick={() => onRequestAuth(false)}
                      className="liquid-glass-accent min-h-[42px] rounded-xl px-5 text-xs font-semibold text-white"
                    >
                      Sign In / Sign Up
                    </motion.button>
                  </div>
                ) : !profile.username ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-6 text-center space-y-4">
                    <div className="liquid-glass-subtle flex h-12 w-12 items-center justify-center rounded-2xl text-[#D4D4D8]">
                      <AtSign className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[#F4F4F5]">
                        Set your @username first
                      </p>
                      <p className="text-xs text-[#A1A1AA] leading-relaxed max-w-xs">
                        Choose a unique 3–15 character handle so friends can find you and message
                        you.
                      </p>
                    </div>
                    <motion.button
                      type="button"
                      whileHover={{scale: 1.02}}
                      whileTap={{scale: 0.96}}
                      onClick={() => onRequestAuth(true)}
                      className="liquid-glass-accent min-h-[42px] rounded-xl px-5 text-xs font-semibold text-white"
                    >
                      Set Display Name &amp; @username
                    </motion.button>
                  </div>
                ) : tab === 'global' ? (
                  <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
                    {globalMessages.length === 0 ? (
                      <div className="py-14 text-center space-y-1.5">
                        <p className="text-xs font-medium text-[#D4D4D8]">
                          Quiet in the lounge right now.
                        </p>
                        <p className="text-[11px] text-[#71717A]">
                          Say hello to start the conversation.
                        </p>
                      </div>
                    ) : (
                      globalMessages.map((msg) => {
                        const isMine = msg.senderId === user.uid;
                        const isFriend = friendUidSet.has(msg.senderId);
                        return (
                          <motion.div
                            key={msg.id}
                            layout="position"
                            initial={{opacity: 0, y: 10, scale: 0.96}}
                            animate={{opacity: 1, y: 0, scale: 1}}
                            transition={SPRING_MSG}
                            className={`group flex flex-col liquid-hover-group ${
                              isMine ? 'items-end' : 'items-start'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 px-1 mb-1">
                              {isMine ? (
                                <span className="font-mono text-[11px] font-semibold liquid-text-shimmer-silver-soft">
                                  @{msg.username}
                                </span>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openDirectMessageWith(msg.senderId, msg.username)
                                    }
                                    title={`Start private 1-on-1 DM with @${msg.username}`}
                                    className="font-mono text-[11px] font-semibold text-[#D4D4D8] liquid-hover-glow underline-offset-2 hover:underline transition-colors"
                                  >
                                    @{msg.username}
                                  </button>
                                  {!isFriend && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        triggerFeedback('pop');
                                        void addFriendDirect(msg.senderId, msg.username);
                                      }}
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
                                  className="p-0.5 text-[#71717A] opacity-70 group-hover:opacity-100 hover:text-white transition-all"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                            <div
                              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed break-words transition-all ${
                                isMine
                                  ? 'liquid-glass-accent text-white rounded-tr-sm shadow-[0_6px_20px_rgba(0,0,0,0.35)]'
                                  : 'liquid-glass-subtle text-[#E4E4E7] rounded-tl-sm'
                              }`}
                            >
                              {msg.text}
                            </div>
                          </motion.div>
                        );
                      })
                    )}
                    <div ref={listEndRef} />
                  </div>
                ) : !activePeer ? (
                  <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
                    {dmThreads.length === 0 ? (
                      <div className="py-12 text-center space-y-2">
                        <p className="text-xs font-medium text-[#D4D4D8]">
                          {friends.length === 0
                            ? 'Add your first friend above'
                            : 'Tap any friend bubble head above to chat'}
                        </p>
                        <p className="text-[11px] text-[#71717A] max-w-xs mx-auto leading-relaxed">
                          Enter a reader&apos;s{' '}
                          <span className="font-mono text-[#D4D4D8]">@username</span> above or tap
                          someone&apos;s handle in Global Chat to start a private DM.
                        </p>
                      </div>
                    ) : (
                      dmThreads.map((thread) => {
                        const isP1Me = thread.participant1 === user.uid;
                        const peerUid = isP1Me ? thread.participant2 : thread.participant1;
                        const peerName = isP1Me
                          ? thread.participant2Name
                          : thread.participant1Name;
                        return (
                          <motion.button
                            key={thread.roomId}
                            type="button"
                            whileHover={{scale: 1.01, y: -1}}
                            whileTap={{scale: 0.98}}
                            transition={SPRING_BUBBLE}
                            onClick={() => {
                              triggerFeedback('pop');
                              setActivePeer({
                                uid: peerUid,
                                username: peerName,
                                roomId: thread.roomId,
                              });
                            }}
                            className="liquid-glass-subtle liquid-hover-group flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left hover:bg-white/[0.08] transition-colors"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] font-mono text-xs font-bold text-[#F4F4F5]">
                              {getBubbleInitials(peerName)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="font-mono text-xs font-semibold text-[#F4F4F5] liquid-hover-glow truncate">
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
                          </motion.button>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
                    {dmMessages.length === 0 ? (
                      <p className="py-12 text-center text-xs text-[#71717A]">
                        Private chat with{' '}
                        <span className="font-mono text-[#D4D4D8]">@{activePeer.username}</span>.
                        Send a message below.
                      </p>
                    ) : (
                      dmMessages.map((msg) => {
                        const isMine = msg.senderId === user.uid;
                        return (
                          <motion.div
                            key={msg.id}
                            layout="position"
                            initial={{opacity: 0, y: 10, scale: 0.96}}
                            animate={{opacity: 1, y: 0, scale: 1}}
                            transition={SPRING_MSG}
                            className={`group flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                          >
                            <div className="flex items-center gap-1.5 px-1 mb-1">
                              <span
                                className={`font-mono text-[10px] ${
                                  isMine
                                    ? 'liquid-text-shimmer-silver-soft font-semibold'
                                    : 'text-[#A1A1AA]'
                                }`}
                              >
                                @{msg.username}
                              </span>
                              <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                                {formatMessageTime(msg.createdAt)}
                              </span>
                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void deleteDirectMessage(activePeer.roomId, msg.id)
                                  }
                                  aria-label="Delete direct message"
                                  className="p-0.5 text-[#71717A] opacity-70 group-hover:opacity-100 hover:text-white transition-all"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                            <div
                              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed break-words ${
                                isMine
                                  ? 'liquid-glass-accent text-white rounded-tr-sm shadow-[0_6px_20px_rgba(0,0,0,0.35)]'
                                  : 'liquid-glass-subtle text-[#E4E4E7] rounded-tl-sm'
                              }`}
                            >
                              {msg.text}
                            </div>
                          </motion.div>
                        );
                      })
                    )}
                    <div ref={listEndRef} />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Composer with Clear Send Limits & Smooth Liquid Glass Progress */}
            {canChat && (tab === 'global' || activePeer) && (
              <form
                onSubmit={(e) => void handleSend(e)}
                className="border-t border-white/10 px-4 py-3 pb-safe space-y-2.5"
              >
                {/* Thin Daily Quota Meter */}
                <div className="space-y-1.5 px-0.5">
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-[#A1A1AA]">
                      {dailyQuota.isReached ? (
                        <>
                          <ShieldAlert className="h-3 w-3 text-[#E4E4E7]" />
                          <span className="text-[#E4E4E7]">Daily limit reached</span>
                        </>
                      ) : burstQuota.isLimited ? (
                        <>
                          <Clock className="h-3 w-3 text-[#E4E4E7]" />
                          <span className="text-[#E4E4E7]">
                            Rate limit ({CHAT_MINUTE_LIMIT}/min) · wait {waitSecLabel}
                          </span>
                        </>
                      ) : (
                        <span>
                          {dailyQuota.remaining}/{dailyQuota.limit} left today ·{' '}
                          {CHAT_MINUTE_LIMIT}/min · 5s gap
                        </span>
                      )}
                    </span>
                    <span
                      className={
                        remainingChars <= 20 ? 'text-[#F4F4F5] font-semibold' : 'text-[#71717A]'
                      }
                    >
                      {draft.length}/{CHAT_MAX_CHARS}
                    </span>
                  </div>
                  <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <motion.div
                      initial={false}
                      animate={{width: `${remainingPct}%`}}
                      transition={{type: 'spring', stiffness: 280, damping: 30}}
                      className={`h-full rounded-full ${
                        dailyQuota.remaining <= 5
                          ? 'bg-white/55'
                          : 'bg-gradient-to-r from-white/35 via-white/75 to-white/90'
                      }`}
                    />
                  </div>
                </div>

                {dailyQuota.isReached ? (
                  <motion.div
                    initial={{opacity: 0, y: 4}}
                    animate={{opacity: 1, y: 0}}
                    className="liquid-glass-subtle rounded-2xl px-3.5 py-2.5 text-center space-y-0.5"
                  >
                    <p className="text-xs font-medium text-[#F4F4F5]">
                      Daily message limit ({CHAT_DAILY_MESSAGE_LIMIT}/{CHAT_DAILY_MESSAGE_LIMIT})
                      reached
                    </p>
                    <p className="font-mono text-[10px] text-[#71717A]">
                      {getTimeUntilChatReset()} · Keeps Mudai fast &amp; spam-free
                    </p>
                  </motion.div>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="liquid-search-bar flex-1 rounded-2xl">
                      <input
                        type="text"
                        maxLength={CHAT_MAX_CHARS}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value.slice(0, CHAT_MAX_CHARS))}
                        placeholder={
                          burstQuota.isLimited
                            ? `Pause ${waitSecLabel} before sending again...`
                            : tab === 'global'
                              ? `Message Global Chat as @${profile.username}...`
                              : `Message @${activePeer?.username}...`
                        }
                        className="min-h-[44px] w-full rounded-2xl bg-transparent px-3.5 text-xs text-[#F4F4F5] placeholder-[#71717A] focus:outline-none"
                      />
                    </div>
                    <motion.button
                      type="submit"
                      whileHover={
                        !sending && draft.trim() && activeWaitMs <= 0 ? {scale: 1.04} : undefined
                      }
                      whileTap={
                        !sending && draft.trim() && activeWaitMs <= 0 ? {scale: 0.92} : undefined
                      }
                      transition={SPRING_BUBBLE}
                      disabled={sending || !draft.trim() || activeWaitMs > 0}
                      aria-label="Send message"
                      className="liquid-glass-accent flex min-h-[44px] min-w-[46px] items-center justify-center rounded-2xl px-3 text-xs font-semibold text-white disabled:opacity-40 transition-opacity"
                    >
                      {waitSecLabel ? (
                        <span className="font-mono text-[11px] tabular-nums">{waitSecLabel}</span>
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </motion.button>
                  </div>
                )}
              </form>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
