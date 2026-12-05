"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { ArrowLeft, ChevronRight, Menu, MessageCircle, UsersRound, X } from "lucide-react";
import { AvatarWithFrame } from "@/components/avatar";
import { DirectMessageConversation } from "@/components/chat/direct-message-conversation";
import { api } from "@/lib/api-client";
import { PremiumBadge } from "@/components/premium-badge";
import type { FriendSummary } from "@/types";
import styles from "./social-chat-overlay.module.css";

interface SocialChatContextValue {
  friends: FriendSummary[];
  setFriends: Dispatch<SetStateAction<FriendSummary[]>>;
  contactsError: string;
  setContactsError: (message: string) => void;
  currentUserId: string;
  setCurrentUserId: (id: string) => void;
  openContacts: (trigger?: HTMLElement | null) => void;
  openConversation: (friend: FriendSummary, trigger?: HTMLElement | null) => void;
}

const SocialChatContext = createContext<SocialChatContextValue | null>(null);

export function useSocialChat() {
  const context = useContext(SocialChatContext);
  if (!context) throw new Error("useSocialChat must be used within SocialChatProvider");
  return context;
}

function isActive(friend: FriendSummary, now: number) {
  if (!friend.lastActiveAt) return false;
  const age = now - new Date(friend.lastActiveAt).getTime();
  return age >= 0 && age <= 15 * 60_000;
}

const subscribeMounted = () => () => {};
const getMountedSnapshot = () => true;
const getServerMountedSnapshot = () => false;

function lastSeen(friend: FriendSummary, now: number) {
  if (isActive(friend, now)) return "Ativo agora";
  if (!friend.lastActiveAt) return "Offline";
  const minutes = Math.max(0, Math.floor((now - new Date(friend.lastActiveAt).getTime()) / 60_000));
  if (minutes < 1) return "Visto há instantes";
  if (minutes < 60) return `Visto há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Visto há ${hours}h`;
  return `Visto há ${Math.floor(hours / 24)}d`;
}

function ContactAvatar({ friend, size = 42, now, reduced }: { friend: FriendSummary; size?: number; now: number; reduced: boolean }) {
  return (
    <span className={styles.avatar}>
      <AvatarWithFrame
        photoUrl={friend.photoUrl}
        name={friend.displayName}
        size={size}
        equippedDecorationId={friend.equippedDecorationId}
      />
      {friend.unreadCount > 0 && (
        <motion.span
          className={styles.unread}
          initial={reduced ? false : { opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={reduced ? { duration: 0.1 } : { type: "spring", stiffness: 500, damping: 22 }}
          aria-label={`${friend.unreadCount} mensagens não lidas`}
        >
          {friend.unreadCount > 99 ? "99+" : friend.unreadCount}
        </motion.span>
      )}
      {isActive(friend, now) && <span className={styles.contactOnline} aria-label="Ativo agora" />}
    </span>
  );
}

function FriendRow({
  friend,
  active,
  now,
  reduced,
  onSelect,
}: {
  friend: FriendSummary;
  active: boolean;
  now: number;
  reduced: boolean;
  onSelect: (friend: FriendSummary, trigger: HTMLElement) => void;
}) {
  return (
    <button
      type="button"
      className={`${styles.friendRow} ${active ? styles.friendRowActive : ""}`}
      onClick={(event) => onSelect(friend, event.currentTarget)}
      aria-current={active ? "true" : undefined}
    >
      <ContactAvatar friend={friend} now={now} reduced={reduced} />
      <span className={styles.friendCopy}>
        <span className={styles.friendName}>
          {friend.displayName}
          {friend.isPremium && <PremiumBadge compact className="ml-1.5" />}
        </span>
        <span className={styles.friendPreview}>
          {friend.unreadCount ? `${friend.unreadCount} mensagem(ns) não lida(s)` : lastSeen(friend, now)}
        </span>
      </span>
      <ChevronRight className={styles.friendChevron} size={15} aria-hidden />
    </button>
  );
}

export function SocialChatProvider({ children }: { children: ReactNode }) {
  const [friends, setFriendsState] = useState<FriendSummary[]>([]);
  const [contactsLoaded, setContactsLoaded] = useState(false);
  const [contactsError, setContactsError] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState<FriendSummary | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());
  const mounted = useSyncExternalStore(subscribeMounted, getMountedSnapshot, getServerMountedSnapshot);
  const openRef = useRef(false);
  const focusReturnRef = useRef<HTMLElement | null>(null);
  const historyEntryRef = useRef(false);
  const reduced = useReducedMotion() ?? false;
  const tiltX = useMotionValue(0);
  const tiltY = useMotionValue(0);
  const springX = useSpring(tiltX, { stiffness: 220, damping: 28 });
  const springY = useSpring(tiltY, { stiffness: 220, damping: 28 });

  const setFriends: Dispatch<SetStateAction<FriendSummary[]>> = useCallback((update) => {
    setFriendsState((current) => typeof update === "function" ? update(current) : update);
    setContactsLoaded(true);
    setContactsError("");
  }, []);

  const startHistoryEntry = useCallback(() => {
    if (typeof window === "undefined" || historyEntryRef.current) return;
    const state = window.history.state;
    window.history.pushState(
      { ...(state && typeof state === "object" ? state : {}), __energyOsSocialChat: true },
      "",
      window.location.href,
    );
    historyEntryRef.current = true;
  }, []);

  const setOpen = useCallback((value: boolean) => {
    openRef.current = value;
    setIsOpen(value);
  }, []);

  const restoreFocus = useCallback(() => {
    requestAnimationFrame(() => {
      const target = focusReturnRef.current;
      if (target?.isConnected) target.focus();
    });
  }, []);

  const openContacts = useCallback((trigger?: HTMLElement | null) => {
    if (!openRef.current) {
      focusReturnRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      startHistoryEntry();
    }
    setSelectedFriend(null);
    setExpanded(false);
    setOpen(true);
  }, [setContactsError, setOpen, startHistoryEntry]);

  const openConversation = useCallback((friend: FriendSummary, trigger?: HTMLElement | null) => {
    if (!openRef.current) {
      focusReturnRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      startHistoryEntry();
    }
    setFriendsState((current) => current.some((item) => item.id === friend.id) ? current : [...current, friend]);
    setContactsLoaded(true);
    setContactsError("");
    setSelectedFriend(friend);
    setExpanded(false);
    setOpen(true);
  }, [setOpen, startHistoryEntry]);

  const closeFromHistory = useCallback(() => {
    historyEntryRef.current = false;
    setOpen(false);
    setSelectedFriend(null);
    restoreFocus();
  }, [restoreFocus, setOpen]);

  const close = useCallback(() => {
    if (!openRef.current) return;
    setOpen(false);
    if (historyEntryRef.current && window.history.state?.__energyOsSocialChat) {
      historyEntryRef.current = false;
      window.history.back();
      restoreFocus();
    } else {
      historyEntryRef.current = false;
      setSelectedFriend(null);
      restoreFocus();
    }
  }, [restoreFocus, setOpen]);

  const dismissForNavigation = useCallback(() => {
    historyEntryRef.current = false;
    setOpen(false);
    setSelectedFriend(null);
    restoreFocus();
  }, [restoreFocus, setOpen]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (!openRef.current) return;
      closeFromHistory();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [closeFromHistory]);

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = document.getElementById("social-chat-dialog");
      const focusable = dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getClientRects().length > 0) : [];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog?.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    requestAnimationFrame(() => {
      const dialog = document.getElementById("social-chat-dialog");
      Array.from(dialog?.querySelectorAll<HTMLElement>("[data-chat-close]") ?? [])
        .find((element) => element.getClientRects().length > 0)?.focus();
    });
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [close, isOpen]);

  const updateFriendRead = useCallback((friendId: string) => {
    setFriendsState((current) => current.map((friend) => (
      friend.id === friendId ? { ...friend, unreadCount: 0 } : friend
    )));
  }, []);

  const setDraft = useCallback((friendId: string, value: string) => {
    setDrafts((current) => ({ ...current, [friendId]: value }));
  }, []);

  const retryContacts = useCallback(async () => {
    setContactsError("");
    setContactsLoaded(false);
    try {
      const { friends: refreshed } = await api.getFriends();
      setFriends(refreshed);
    } catch {
      setContactsError("Não foi possível carregar seus contatos.");
      setContactsLoaded(true);
    }
  }, [setFriends]);

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    tiltY.set(((event.clientX - rect.left) / rect.width - 0.5) * 6);
    tiltX.set(-((event.clientY - rect.top) / rect.height - 0.5) * 6);
  }, [reduced, tiltX, tiltY]);

  const resetTilt = useCallback(() => {
    tiltX.set(0);
    tiltY.set(0);
  }, [tiltX, tiltY]);

  const sortedFriends = [...friends].sort((a, b) => (
    Number(isActive(b, now)) - Number(isActive(a, now)) ||
    Number(b.unreadCount > 0) - Number(a.unreadCount > 0) ||
    a.displayName.localeCompare(b.displayName, "pt-BR")
  ));

  return (
    <SocialChatContext.Provider value={{
      friends,
      setFriends,
      contactsError,
      setContactsError,
      currentUserId,
      setCurrentUserId,
      openContacts,
      openConversation,
    }}>
      {children}
      {mounted && createPortal(
        <AnimatePresence onExitComplete={() => {
          setSelectedFriend(null);
          setExpanded(false);
        }}>
          {isOpen && (
            <motion.div
              className={styles.backdrop}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0.12 : 0.24 }}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) close();
              }}
            >
              <div className={styles.ambient} aria-hidden>
                <span />
                <span />
                <span />
                <div className={styles.grid} />
              </div>
              <motion.div
                id="social-chat-dialog"
                role="dialog"
                aria-modal="true"
                aria-label="Mensagens"
                tabIndex={-1}
                className={`${styles.panel} panel`}
                data-chat-selected={selectedFriend ? "true" : "false"}
                style={{
                  transformPerspective: 1100,
                  rotateX: springX,
                  rotateY: springY,
                }}
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, rotateX: 2, y: 18 }}
                animate={{ opacity: 1, scale: 1, rotateX: 0, rotateY: 0, y: 0 }}
                exit={reduced
                  ? { opacity: 0, transition: { duration: 0.12 } }
                  : { opacity: 0, scale: 0.97, rotateX: -1, y: 12, transition: { duration: 0.16, ease: "easeOut" } }}
                transition={reduced
                  ? { duration: 0.12 }
                  : { type: "spring", stiffness: 220, damping: 26, mass: 0.85 }}
                onPointerMove={handlePointerMove}
                onPointerLeave={resetTilt}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className={styles.topHighlight} aria-hidden />
                <aside className={styles.rail} aria-label="Contatos">
                  <button
                    type="button"
                    className={styles.expandButton}
                    onClick={() => setExpanded((value) => !value)}
                    aria-label={expanded ? "Recolher contatos" : "Expandir contatos"}
                    aria-expanded={expanded}
                  >
                    {expanded ? <X size={18} /> : <Menu size={19} />}
                  </button>
                  <div className={styles.railContacts}>
                    {sortedFriends.slice(0, 7).map((friend) => (
                      <button
                        key={friend.id}
                        type="button"
                        className={`${styles.railContact} ${selectedFriend?.id === friend.id ? styles.railContactActive : ""}`}
                        onClick={(event) => openConversation(friend, event.currentTarget)}
                        aria-label={`Conversar com ${friend.displayName}${friend.unreadCount ? `, ${friend.unreadCount} não lidas` : ""}`}
                        aria-current={selectedFriend?.id === friend.id ? "true" : undefined}
                      >
                        <ContactAvatar friend={friend} size={42} now={now} reduced={reduced} />
                      </button>
                    ))}
                    {sortedFriends.length === 0 && <UsersRound className={styles.railEmptyIcon} size={20} aria-hidden />}
                  </div>
                </aside>

                <div className={`${styles.expandedContacts} ${expanded ? styles.expandedContactsOpen : ""}`} aria-hidden={!expanded}>
                  <div className={styles.listHeader}>
                    <div><p className={styles.kicker}>ENERGYOS · SOCIAL</p><h2>Mensagens</h2></div>
                    <span className={styles.onlineCount}>{friends.filter((friend) => isActive(friend, now)).length} ONLINE</span>
                  </div>
                  <ContactList
                    friends={sortedFriends}
                    now={now}
                    loading={!contactsLoaded}
                    error={contactsError}
                    reduced={reduced}
                    selectedFriendId={selectedFriend?.id}
                    onRetry={() => { void retryContacts(); }}
                    onSelect={(friend, trigger) => openConversation(friend, trigger)}
                  />
                </div>

                <section className={styles.conversation}>
                  {selectedFriend ? (
                    <>
                      <header className={styles.chatHeader}>
                        <button
                          type="button"
                          className={`${styles.headerIcon} ${styles.mobileBack}`}
                          onClick={() => setSelectedFriend(null)}
                          aria-label="Voltar para contatos"
                        >
                          <ArrowLeft size={18} />
                        </button>
                        <ContactAvatar friend={selectedFriend} size={42} now={now} reduced={reduced} />
                        <div className={styles.headerIdentity}>
                          <h2>
                            {selectedFriend.displayName}
                            {selectedFriend.isPremium && <PremiumBadge compact className="ml-2 align-middle" />}
                          </h2>
                          <p>
                            <span className={`${styles.presenceDot} ${isActive(selectedFriend, now) ? styles.presenceOnline : ""}`} />
                            {lastSeen(selectedFriend, now)}
                          </p>
                        </div>
                        <span className={styles.onlineLabel}>{isActive(selectedFriend, now) ? "ONLINE" : "ENERGYOS"}</span>
                        <button
                          data-chat-close
                          type="button"
                          className={styles.headerIcon}
                          onClick={close}
                          aria-label="Fechar mensagens"
                        >
                          <X size={19} />
                        </button>
                      </header>
                      <div className={styles.messageStage}>
                        {currentUserId ? (
                          <DirectMessageConversation
                            key={selectedFriend.id}
                            friend={selectedFriend}
                            currentUserId={currentUserId}
                            draft={drafts[selectedFriend.id] ?? ""}
                            onDraftChange={(value) => setDraft(selectedFriend.id, value)}
                            onRead={() => updateFriendRead(selectedFriend.id)}
                          />
                        ) : (
                          <div className="flex flex-1 items-center justify-center" aria-label="Preparando conversa" aria-busy="true">
                            <span className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className={styles.contactsScreen}>
                      <header className={styles.contactsHeader}>
                        <div>
                          <p className={styles.kicker}>ENERGYOS · SOCIAL</p>
                          <h2>Suas mensagens</h2>
                        </div>
                        <button
                          data-chat-close
                          type="button"
                          className={styles.headerIcon}
                          onClick={close}
                          aria-label="Fechar mensagens"
                        >
                          <X size={19} />
                        </button>
                      </header>
                      {friends.length === 0 && contactsLoaded ? (
                        <div className={styles.emptyState}>
                          <span><MessageCircle size={25} /></span>
                          <h3>Seu próximo papo começa aqui</h3>
                          <p>Encontre amigos para trocar ideias e manter a energia em movimento.</p>
                          <Link href="/social?panel=friends" onClick={dismissForNavigation} className={styles.findFriends}>
                            <UsersRound size={15} /> Encontrar amigos
                          </Link>
                        </div>
                      ) : (
                        <ContactList
                          friends={sortedFriends}
                          now={now}
                          loading={!contactsLoaded}
                          error={contactsError}
                          reduced={reduced}
                          onRetry={() => { void retryContacts(); }}
                          onSelect={(friend, trigger) => openConversation(friend, trigger)}
                        />
                      )}
                    </div>
                  )}
                </section>

                <div className={styles.mobileContacts}>
                  <div className={styles.contactsHeader}>
                    <div><p className={styles.kicker}>ENERGYOS · SOCIAL</p><h2>Mensagens</h2></div>
                    <button data-chat-close type="button" className={styles.headerIcon} onClick={close} aria-label="Fechar mensagens">
                      <X size={19} />
                    </button>
                  </div>
                  {friends.length === 0 && contactsLoaded ? (
                    <div className={styles.emptyState}>
                      <span><MessageCircle size={25} /></span>
                      <h3>Nenhuma conversa ainda</h3>
                      <p>Encontre amigos para começar uma conversa.</p>
                      <Link href="/social?panel=friends" onClick={dismissForNavigation} className={styles.findFriends}>
                        <UsersRound size={15} /> Encontrar amigos
                      </Link>
                    </div>
                  ) : (
                    <ContactList
                      friends={sortedFriends}
                      now={now}
                      loading={!contactsLoaded}
                      error={contactsError}
                      reduced={reduced}
                      selectedFriendId={selectedFriend?.id}
                      onRetry={() => { void retryContacts(); }}
                      onSelect={(friend, trigger) => openConversation(friend, trigger)}
                    />
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </SocialChatContext.Provider>
  );
}

function ContactList({
  friends,
  now,
  loading,
  error,
  reduced,
  selectedFriendId,
  onRetry,
  onSelect,
}: {
  friends: FriendSummary[];
  now: number;
  loading: boolean;
  error: string;
  reduced: boolean;
  selectedFriendId?: string;
  onRetry: () => void;
  onSelect: (friend: FriendSummary, trigger: HTMLElement) => void;
}) {
  if (loading) {
    return (
      <div className={styles.contactList} aria-label="Carregando contatos" aria-busy="true">
        {[0, 1, 2, 3].map((item) => <div key={item} className={styles.contactSkeleton} />)}
      </div>
    );
  }
  if (error) {
    return (
      <div className={styles.contactError} role="alert">
        <p>{error}</p>
        <button type="button" onClick={onRetry}>Tentar novamente</button>
      </div>
    );
  }
  if (!friends.length) {
    return <p className={styles.noContacts}>Nenhum contato disponível.</p>;
  }
  return (
    <div className={styles.contactList}>
      {friends.map((friend) => (
        <FriendRow key={friend.id} friend={friend} active={friend.id === selectedFriendId} now={now} reduced={reduced} onSelect={onSelect} />
      ))}
    </div>
  );
}
