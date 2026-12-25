"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronUp, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import type { FocusRoom } from "@/lib/db/focus-rooms";
import { focusRoomRemainingMs } from "@/lib/focus-room-timer";
import { formatCountdownMmSs } from "@/lib/focus-duration";
import { Avatar } from "@/components/avatar";
import { useProfile } from "@/lib/profile-context";

const MINIMIZED_KEY = "energyos:focus-room-widget:minimized";
const POLL_MS = 15_000;

const subscribeMounted = () => () => {};
const getMountedSnapshot = () => true;
const getServerMountedSnapshot = () => false;

function isLiveRoom(room: FocusRoom): boolean {
  return room.status === "active" || room.status === "paused";
}

/**
 * Floating focus-room countdown. Mounted once in the app shell so it survives
 * navigation: it polls the user's rooms, picks the live one they're in, and
 * shows the server-authoritative remaining time. Clicking opens the room via
 * the /salas-de-foco?room= deep link. Disappears when the room finishes.
 */
export function FocusRoomWidget() {
  const { user, loading } = useAuth();
  const {
    photoUrl: contextPhotoUrl,
    displayName: contextDisplayName,
    equippedDecorationId: contextEquippedDecorationId,
  } = useProfile();
  const router = useRouter();
  const pathname = usePathname();
  // The room is stored together with the profile it belongs to so a stale room
  // can never leak across an account switch — render only on an exact match.
  const [roomState, setRoomState] = useState<{ profileId: string; room: FocusRoom } | null>(null);
  const [myProfileId, setMyProfileId] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [minimized, setMinimized] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(MINIMIZED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const mounted = useSyncExternalStore(subscribeMounted, getMountedSnapshot, getServerMountedSnapshot);
  const inflightRef = useRef(false);

  const toggleMinimized = useCallback(() => {
    setMinimized((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(MINIMIZED_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Resolve the hashed profile id once — participant profileId comparisons
  // must use it, not the raw Firebase uid.
  useEffect(() => {
    if (!user) return;
    let active = true;
    api.getProfile()
      .then(({ user: profile }) => { if (active) setMyProfileId(profile?.id ?? null); })
      .catch(() => {});
    return () => { active = false; };
  }, [user]);

  const refresh = useCallback(async () => {
    // Membership is matched by hashed profile id — until it resolves we can't
    // tell which room is ours, so wait for the next poll instead of guessing.
    if (!user || !myProfileId || inflightRef.current) return;
    inflightRef.current = true;
    try {
      const { rooms, serverTime } = await api.getFocusRooms();
      if (serverTime) {
        setServerOffsetMs(new Date(serverTime).getTime() - Date.now());
      }
      const live = (rooms ?? []).filter((r) => {
        if (!isLiveRoom(r)) return false;
        const mine = r.participants.find((p) => p.profileId === myProfileId);
        // Still in the room: focusing, or waiting out the start grace period.
        return !!mine && mine.sessionStatus !== "left" && mine.sessionStatus !== "completed";
      });
      // If several live rooms exist (shouldn't, but be safe), show the one
      // ending soonest.
      live.sort((a, b) => {
        const am = a.endsAt ? new Date(a.endsAt).getTime() : Number.MAX_SAFE_INTEGER;
        const bm = b.endsAt ? new Date(b.endsAt).getTime() : Number.MAX_SAFE_INTEGER;
        return am - bm;
      });
      setRoomState(live[0] ? { profileId: myProfileId, room: live[0] } : null);
    } catch {
      // Keep the last known room on transient errors; the next poll retries.
    } finally {
      inflightRef.current = false;
    }
  }, [user, myProfileId]);

  // Poll on mount, on route change, on window focus, and on an interval.
  useEffect(() => {
    if (loading || !user) return;
    // Defer the first fetch past the effect body — refresh() sets state once
    // the request resolves, and the linter only allows that asynchronously.
    const first = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [loading, user, pathname, refresh]);

  const room = roomState && roomState.profileId === myProfileId ? roomState.room : null;
  const running = room?.status === "active" || room?.status === "paused";
  const remainingMs = useMemo(
    () => (running ? focusRoomRemainingMs(room, nowMs, serverOffsetMs) : null),
    [room, running, nowMs, serverOffsetMs],
  );

  // 1s ticker while a live room is shown — display only; the server decides
  // when the room actually finishes (lazy finalization on the next read).
  useEffect(() => {
    if (!room || !running) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [room, running]);

  // Hide as soon as the countdown reaches zero — the server finalizes the
  // room on its next read, and a finished room must never keep the widget.
  const finished = remainingMs !== null && remainingMs <= 0 && room?.status === "active";
  const visibleRoom = room && !finished ? room : null;

  const remainingSeconds = remainingMs !== null ? Math.ceil(remainingMs / 1000) : 0;
  const paused = room?.status === "paused";

  if (!mounted || loading || !user || !visibleRoom) return null;

  const avatars = visibleRoom.participants
    .filter((p) => p.sessionStatus !== "left")
    .slice(0, 4);

  const openRoom = () => router.push(`/salas-de-foco?room=${visibleRoom.id}`);

  return (
    <div className="pointer-events-none fixed right-3 top-20 z-50 lg:right-6">
      <AnimatePresence mode="wait" initial={false}>
        {minimized ? (
          <motion.button
            key="min"
            type="button"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.18 }}
            onClick={openRoom}
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-cyan-300/30 bg-[#0d1b2e]/90 px-3.5 py-2 text-sm font-semibold tabular-nums text-cyan-100 shadow-lg shadow-black/40 backdrop-blur-md transition-colors hover:border-cyan-300/60"
            title="Abrir sala de foco"
          >
            <span className={`h-2 w-2 rounded-full ${paused ? "bg-amber-400" : "animate-pulse bg-emerald-400"}`} />
            {formatCountdownMmSs(remainingSeconds)}
            <span
              role="button"
              tabIndex={0}
              aria-label="Expandir timer"
              onClick={(e) => { e.stopPropagation(); toggleMinimized(); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); toggleMinimized(); } }}
              className="ml-0.5 rounded-full p-0.5 text-cyan-200/70 hover:bg-white/10 hover:text-cyan-100"
            >
              <ChevronUp size={14} />
            </span>
          </motion.button>
        ) : (
          <motion.div
            key="full"
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={openRoom}
            className="pointer-events-auto w-52 cursor-pointer rounded-2xl border border-cyan-300/25 bg-[#0d1b2e]/90 p-3 shadow-xl shadow-black/40 backdrop-blur-md transition-colors hover:border-cyan-300/50"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center -space-x-2">
                {avatars.map((p) => {
                  const isMe = p.profileId === myProfileId;
                  const displayName = isMe
                    ? (contextDisplayName ?? p.profile?.displayName)
                    : p.profile?.displayName;
                  return (
                    <Avatar
                      key={p.id}
                      photoUrl={isMe ? contextPhotoUrl : p.profile?.photoUrl}
                      name={displayName}
                      size={26}
                      equippedDecorationId={isMe ? contextEquippedDecorationId : p.profile?.equippedDecorationId}
                      className="ring-2 ring-[#0d1b2e]"
                    />
                  );
                })}
                {visibleRoom.participants.filter((p) => p.sessionStatus !== "left").length > avatars.length && (
                  <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-white/10 text-[10px] font-semibold text-cyan-100 ring-2 ring-[#0d1b2e]">
                    +{visibleRoom.participants.filter((p) => p.sessionStatus !== "left").length - avatars.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="Minimizar timer"
                onClick={(e) => { e.stopPropagation(); toggleMinimized(); }}
                className="rounded-full p-1 text-cyan-200/70 transition-colors hover:bg-white/10 hover:text-cyan-100"
              >
                <ChevronDown size={15} />
              </button>
            </div>
            <div className="mt-2 flex items-end justify-between gap-2">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-cyan-200/60">
                  {paused ? "Pausado" : "Em foco"}
                </div>
                <div className="font-display text-2xl font-bold tabular-nums leading-none text-cyan-50">
                  {formatCountdownMmSs(remainingSeconds)}
                </div>
              </div>
              <div className="flex items-center gap-1 text-[10px] text-cyan-200/60">
                <Users size={11} />
                {visibleRoom.participants.filter((p) => p.sessionStatus !== "left").length}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
