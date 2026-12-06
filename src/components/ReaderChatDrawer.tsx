import React, {useEffect, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  AtSign,
  Cookie,
  Globe,
  Send,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {
  CHAT_DAILY_MESSAGE_LIMIT,
  CHAT_MAX_CHARS,
  CHAT_QUERY_LIMIT,
  deleteGlobalChatMessage,
  getDailyChatQuota,
  getDailyGlobalMessageId,
  getTimeUntilChatReset,
  hasSentGlobalMessageToday,
  recordDailyChatSend,
  sendGlobalChatMessage,
  subscribeGlobalChat,
  type DailyChatQuota,
} from '../services/chatService';
import {triggerFeedback} from '../services/feedbackService';
import {MAC_BACKDROP_TRANSITION} from '../services/macMotion';
import type {GlobalChatMessage} from '../types/reader';

interface ReaderChatDrawerProps {
  open: boolean;
  onClose: () => void;
  onRequestAuth: (forceUsername?: boolean) => void;
}

const EASE_FLOW = [0.22, 1, 0.36, 1] as const;
const SPRING_DRAWER = {type: 'spring' as const, stiffness: 340, damping: 32, mass: 0.84};
const SPRING_MSG = {type: 'spring' as const, stiffness: 430, damping: 32, mass: 0.74};
const SPRING_BUBBLE = {type: 'spring' as const, stiffness: 460, damping: 28};

function formatMessageTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
  } catch {
    return '';
  }
}

export const ReaderChatDrawer: React.FC<ReaderChatDrawerProps> = ({
  open,
  onClose,
  onRequestAuth,
}) => {
  const {user, profile, notify} = useApp();

  const [globalMessages, setGlobalMessages] = useState<GlobalChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [checkingQuota, setCheckingQuota] = useState(false);
  const [dailyQuota, setDailyQuota] = useState<DailyChatQuota>(() => getDailyChatQuota(user?.uid));
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const drawerMountedRef = useRef(false);

  const canChat = Boolean(user && profile.username);

  // Refresh local + Firestore daily quota & trigger soft feedback when drawer opens/closes
  useEffect(() => {
    if (open) {
      setDailyQuota(getDailyChatQuota(user?.uid));
      if (user?.uid) {
        let cancelled = false;
        setCheckingQuota(true);
        void hasSentGlobalMessageToday(user.uid)
          .then((sentToday) => {
            if (!cancelled && sentToday) {
              setDailyQuota(recordDailyChatSend(user.uid));
            }
          })
          .finally(() => {
            if (!cancelled) setCheckingQuota(false);
          });
        return () => {
          cancelled = true;
        };
      }
    }
    if (!drawerMountedRef.current) {
      drawerMountedRef.current = true;
      return;
    }
    triggerFeedback(open ? 'suckOpen' : 'suckClose');
  }, [open, user?.uid]);

  // Attach Global Chat real-time listener ONLY when drawer is open and user is authenticated
  useEffect(() => {
    if (!open || !user) return;
    const unsub = subscribeGlobalChat(
      (msgs) => {
        setGlobalMessages(msgs);
        const todayId = getDailyGlobalMessageId(user.uid);
        if (msgs.some((m) => m.id === todayId)) {
          setDailyQuota(recordDailyChatSend(user.uid));
        }
      },
      () => notify('Unable to load Global Chat right now.', 'error'),
    );
    return () => unsub();
  }, [open, user, notify]);

  // Auto-scroll to latest message
  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'});
  }, [open, globalMessages.length]);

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

    const freshQuota = getDailyChatQuota(user.uid);
    setDailyQuota(freshQuota);
    if (freshQuota.isReached) {
      notify(
        `You already sent your 1 Global Chat message today. ${getTimeUntilChatReset()}.`,
        'neutral',
      );
      return;
    }

    const clean = draft.trim().slice(0, CHAT_MAX_CHARS);
    if (!clean) return;

    setSending(true);
    setDraft('');
    triggerFeedback('pop');

    try {
      await sendGlobalChatMessage({
        senderId: user.uid,
        username: profile.username,
        text: clean,
        isAdFree: Boolean(profile.isAdFree || profile.cookieSupporter),
      });
      setDailyQuota(recordDailyChatSend(user.uid));
    } catch (err) {
      if (err instanceof Error && err.message === 'DAILY_LIMIT_REACHED') {
        setDailyQuota(recordDailyChatSend(user.uid));
        notify(
          `You already sent your 1 Global Chat message today. ${getTimeUntilChatReset()}.`,
          'neutral',
        );
      } else {
        setDraft(clean);
        notify('Message could not be sent. Please try again.', 'error');
      }
    } finally {
      setSending(false);
    }
  };

  const remainingChars = CHAT_MAX_CHARS - draft.length;
  const remainingPct = dailyQuota.isReached ? 0 : 100;
  const viewKey = !user ? 'signed-out' : !profile.username ? 'no-handle' : 'global';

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
            aria-label="Global Chat"
            className="liquid-glass-modal flex h-full w-full max-w-md flex-col border-l border-white/14 shadow-[-24px_0_70px_rgba(0,0,0,0.75)]"
          >
            {/* Top Drawer Header */}
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5 pt-safe">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="liquid-glass-subtle flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#F4F4F5]">
                  <Globe className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold tracking-tight text-[#F4F4F5]">
                    Global Chat
                  </h2>
                  <p className="truncate font-mono text-[10px] text-[#71717A]">
                    1 message per person per day · Latest {CHAT_QUERY_LIMIT}
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileHover={{scale: 1.06}}
                whileTap={{scale: 0.9}}
                onClick={onClose}
                aria-label="Close Global Chat"
                className="flex min-h-[40px] min-w-[40px] -mr-1 items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </motion.button>
            </div>

            {/* Body */}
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
                        Sign in to join Global Chat
                      </p>
                      <p className="text-xs text-[#A1A1AA] leading-relaxed max-w-xs">
                        Sign in to read messages and post your 1 daily message to the Mudai
                        community.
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
                        Choose a unique 3–15 character handle before posting in Global Chat.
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
                ) : (
                  <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
                    {globalMessages.length === 0 ? (
                      <div className="py-14 text-center space-y-1.5">
                        <p className="text-xs font-medium text-[#D4D4D8]">
                          Quiet in Global Chat right now.
                        </p>
                        <p className="text-[11px] text-[#71717A]">
                          Share your 1 daily message with fellow readers.
                        </p>
                      </div>
                    ) : (
                      globalMessages.map((msg) => {
                        const isMine = msg.senderId === user.uid;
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
                              <span
                                className={`font-mono text-[11px] font-semibold ${
                                  isMine
                                    ? 'liquid-text-shimmer-silver-soft'
                                    : 'text-[#D4D4D8]'
                                }`}
                              >
                                @{msg.username}
                              </span>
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
                )}
              </motion.div>
            </AnimatePresence>

            {/* Composer: Strictly 1 Message Per Person Per Day */}
            {canChat && (
              <form
                onSubmit={(e) => void handleSend(e)}
                className="border-t border-white/10 px-4 py-3 pb-safe space-y-2.5"
              >
                <div className="space-y-1.5 px-0.5">
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-[#A1A1AA]">
                      {dailyQuota.isReached ? (
                        <>
                          <ShieldAlert className="h-3 w-3 text-[#E4E4E7]" />
                          <span className="text-[#E4E4E7]">1/1 message used today</span>
                        </>
                      ) : (
                        <span>
                          {dailyQuota.remaining}/{CHAT_DAILY_MESSAGE_LIMIT} message left today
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
                      className="h-full rounded-full bg-gradient-to-r from-white/35 via-white/75 to-white/90"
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
                      You&apos;ve posted your 1 message for today
                    </p>
                    <p className="font-mono text-[10px] text-[#71717A]">
                      {getTimeUntilChatReset()} · Global Chat allows 1 message per person daily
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
                        placeholder={`Post your 1 daily message as @${profile.username}...`}
                        className="min-h-[44px] w-full rounded-2xl bg-transparent px-3.5 text-xs text-[#F4F4F5] placeholder-[#71717A] focus:outline-none"
                      />
                    </div>
                    <motion.button
                      type="submit"
                      whileHover={!sending && !checkingQuota && draft.trim() ? {scale: 1.04} : undefined}
                      whileTap={!sending && !checkingQuota && draft.trim() ? {scale: 0.92} : undefined}
                      transition={SPRING_BUBBLE}
                      disabled={sending || checkingQuota || !draft.trim()}
                      aria-label="Send Global Chat message"
                      className="liquid-glass-accent flex min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl text-white disabled:opacity-45 shrink-0"
                    >
                      <Send className="h-4 w-4" />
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
