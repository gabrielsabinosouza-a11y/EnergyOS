"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Crown, Flame, MessageCircle, Plus, Radio, Sparkles, UsersRound, Zap } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AvatarWithFrame } from "@/components/avatar";
import { Header } from "@/components/navigation";
import { useLanguage } from "@/lib/language-context";
import { api } from "@/lib/api-client";
import type { DailyFocusLeaderboardResponse } from "@/lib/daily-focus-leaderboard";
import { LevelBadge } from "@/components/level-badge";
import type { FriendSummary, GroupSummary, User } from "@/types";
import { useSocialChat } from "@/components/social/social-chat-provider";
import { useProfile } from "@/lib/profile-context";

const VISIBLE_TOP = 10;
const LEVEL_BY_RANK_NAME: Record<string, number> = { Explorador: 1, Aprendiz: 2, Veterano: 3, Mestre: 4 };

function activeNow(friend: FriendSummary, now: number): boolean {
  if (!friend.lastActiveAt) return false;
  const elapsed = now - new Date(friend.lastActiveAt).getTime();
  return elapsed >= 0 && elapsed <= 15 * 60_000;
}

function formatFocusTime(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}min`;
}

export default function SocialHome() {
  const reduced = useReducedMotion() ?? false;
  const { t } = useLanguage();
  const { friends, setFriends, setContactsError, setCurrentUserId, openContacts, openConversation } = useSocialChat();
  const {
    profileId: currentProfileId,
    photoUrl: currentPhotoUrl,
    displayName: currentDisplayName,
    equippedDecorationId: currentEquippedDecorationId,
  } = useProfile();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [profile, setProfile] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [leaderboard, setLeaderboard] = useState<DailyFocusLeaderboardResponse | null>(null);
  const [leaderboardError, setLeaderboardError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const friendSliderRef = useRef<HTMLDivElement>(null);
  const groupSliderRef = useRef<HTMLDivElement>(null);
  const scrollSlider = useCallback((ref: React.RefObject<HTMLDivElement | null>, direction: -1 | 1) => {
    const element = ref.current;
    if (!element) return;
    element.scrollBy({ left: direction * Math.max(element.clientWidth * 0.75, 220), behavior: reduced ? "instant" : "smooth" });
  }, [reduced]);
  const handleSliderKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.currentTarget.scrollBy({
      left: (event.key === "ArrowRight" ? 1 : -1) * Math.max(event.currentTarget.clientWidth * 0.75, 220),
      behavior: reduced ? "instant" : "smooth",
    });
  }, [reduced]);

  const loadLeaderboard = useCallback(async () => {
    try {
      setLeaderboardError("");
      setLeaderboard(await api.getDailyFocusLeaderboard());
    } catch {
      setLeaderboardError(t("social.errors.leaderboard", "Não foi possível atualizar o ranking agora."));
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.getFriends(), api.getGroups(), api.getProfile()])
      .then(([friendsResult, groupsResult, profileResult]) => {
        if (!active) return;
        setFriends(friendsResult.friends);
        setGroups(groupsResult.groups);
        setProfile(profileResult.user);
        setCurrentUserId(profileResult.user.id);
      })
      .catch(() => {
        if (active) {
          setError(t("social.errors.network", "Não foi possível carregar sua rede social."));
          setContactsError(t("social.errors.contacts", "Não foi possível carregar seus contatos."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const initialLoad = window.setTimeout(() => { void loadLeaderboard(); }, 0);
    const poll = window.setInterval(() => { void loadLeaderboard(); }, 30_000);
    const tick = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      active = false;
      window.clearTimeout(initialLoad);
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [loadLeaderboard, setContactsError, setCurrentUserId, setFriends]);

  const activeFriends = useMemo(() => friends.filter((friend) => activeNow(friend, now)).length, [friends, now]);
  const unreadCount = useMemo(() => (
    friends.reduce((sum, friend) => sum + friend.unreadCount, 0) +
    groups.reduce((sum, group) => sum + group.unreadCount, 0)
  ), [friends, groups]);
  const friendList = useMemo(
    () => [...friends].sort((a, b) => Number(activeNow(b, now)) - Number(activeNow(a, now)) || a.displayName.localeCompare(b.displayName)),
    [friends, now],
  );
  const countdown = leaderboard ? Math.max(0, new Date(leaderboard.resetAt).getTime() - now) : 0;
  const countdownText = leaderboard
    ? `${String(Math.floor(countdown / 3_600_000)).padStart(2, "0")}:${String(Math.floor((countdown % 3_600_000) / 60_000)).padStart(2, "0")}:${String(Math.floor((countdown % 60_000) / 1_000)).padStart(2, "0")}`
    : "—";
  const dateLabel = leaderboard
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${leaderboard.date}T12:00:00Z`))
    : "";
  const pinnedPosition = leaderboard?.yourPosition &&
    (!leaderboard.yourPosition.visible || leaderboard.yourPosition.rank > VISIBLE_TOP)
    ? leaderboard.yourPosition
    : null;

  return (
    <AppShell>
      <main className="min-h-screen px-3 py-7 sm:px-6 lg:px-10 lg:py-10">
        <div className="relative">
          <Header eyebrow={t("social.eyebrow", "SOCIAL")} title={t("social.title", "Social")} />
          <button
            type="button"
            onClick={(event) => openContacts(event.currentTarget)}
            className="absolute right-0 top-0 inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text)] shadow-[inset_0_1px_0_rgba(255,255,255,.06)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-bg)] hover:text-[var(--accent)] active:scale-[.97] sm:px-4 sm:text-sm"
          >
            <MessageCircle size={16} />
            <span>{t("social.messages", "Mensagens")}</span>
            {unreadCount > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--bg-primary)]">{unreadCount > 99 ? "99+" : unreadCount}</span>}
          </button>
        </div>
        <section className="panel mb-7 overflow-hidden border border-emerald-200/[.11] bg-[radial-gradient(ellipse_at_top_right,rgba(26,104,97,.2),transparent_42%),linear-gradient(135deg,rgba(10,27,42,.96),rgba(7,22,32,.92))] p-5 sm:p-7">
          <div className="mb-6 flex items-start gap-3">
            <div className="rounded-2xl border border-cyan-100/10 bg-cyan-200/[.07] p-3 text-cyan-200"><Sparkles size={20} /></div>
            <div>
              <p className="eyebrow muted mb-1">{t("social.heroEyebrow", "SUA REDE EM MOVIMENTO")}</p>
              <h2 className="font-display text-xl font-semibold text-[var(--text)] sm:text-2xl">{t("social.heroTitle", "Conecte-se. Evolua. Cresça.")}</h2>
              <p className="mt-1 max-w-2xl text-sm text-[var(--text-muted)]">{t("social.heroBody", "Celebre consistência, acompanhe seu círculo e mantenha a energia em movimento.")}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <SummaryStat label={t("social.stats.friends", "Amigos")} value={loading ? "—" : friends.length} icon={<UsersRound size={14} />} />
            <SummaryStat label={t("social.stats.active", "Ativos · 15 min")} value={loading ? "—" : activeFriends} icon={<Radio size={14} />} />
            <SummaryStat label={t("social.stats.unread", "Não lidas")} value={loading ? "—" : unreadCount} icon={<MessageCircle size={14} />} />
            <SummaryStat label={t("social.stats.streak", "Dias de sequência")} value={loading ? "—" : profile?.currentStreak ?? 0} icon={<Flame size={14} />} />
          </div>
        </section>

        {error && <p role="alert" className="mb-5 rounded-xl border border-red-300/20 bg-red-400/[.06] px-4 py-3 text-sm text-red-200">{error}</p>}

        <div className="grid items-start gap-7 xl:grid-cols-[minmax(0,1.65fr)_minmax(330px,.85fr)]">
          <div className="min-w-0 space-y-8">
            <SliderSection
              title={t("social.friends.title", "Amigos")}
              eyebrow={t("social.friends.eyebrow", "SUAS CONEXÕES EM DESTAQUE")}
              href="/social?panel=friends"
              sliderRef={friendSliderRef}
              onSliderKeyDown={handleSliderKeyDown}
              onScrollLeft={() => scrollSlider(friendSliderRef, -1)}
              onScrollRight={() => scrollSlider(friendSliderRef, 1)}
              reduced={reduced}
              empty={!loading && friends.length === 0}
              emptyMessage={t("social.friends.emptyMessage", "Seu círculo começa com uma conexão. Encontre pessoas para compartilhar seus momentos de foco.")}
              emptyAction={t("social.friends.emptyAction", "Encontrar pessoas")}
            >
              <Link
                href="/social?panel=friends"
                className="snap-start flex w-[92px] shrink-0 flex-col items-center gap-2 rounded-2xl p-2 text-center transition hover:bg-white/[.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200"
              >
                <span className="grid h-[72px] w-[72px] place-items-center rounded-full border border-dashed border-cyan-100/25 bg-cyan-200/[.05] text-cyan-100"><Plus size={25} /></span>
                <span className="text-xs font-medium text-cyan-100">{t("social.addFriend", "Adicionar amigo")}</span>
              </Link>
              {friendList.slice(0, 20).map((friend) => {
                const isActive = activeNow(friend, now);
                return (
                  <div key={friend.id} className="snap-start flex w-[100px] shrink-0 flex-col items-center text-center">
                    <Link
                      href={`/perfil/${encodeURIComponent(friend.id)}`}
                      aria-label={`Ver perfil de ${friend.displayName}`}
                      className="group relative rounded-full p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200"
                    >
                      <span className={`block rounded-full p-[3px] ${isActive ? "bg-gradient-to-br from-emerald-300 to-cyan-300 shadow-[0_0_18px_rgba(74,222,128,.25)]" : "bg-white/10"}`}>
                        <AvatarWithFrame photoUrl={friend.photoUrl} name={friend.displayName} size={66} equippedDecorationId={friend.equippedDecorationId} />
                      </span>
                      <span className={`absolute bottom-1 right-1 h-3.5 w-3.5 rounded-full border-2 border-[#0b1b25] ${isActive ? "bg-emerald-300" : "bg-slate-500"}`} aria-label={isActive ? "Ativo" : "Offline"} />
                    </Link>
                    <Link href={`/perfil/${encodeURIComponent(friend.id)}`} className="mt-1 max-w-full truncate text-xs font-medium text-[var(--text)] hover:text-cyan-100">
                      {friend.displayName}
                    </Link>
                    <span className="mt-1 flex items-center gap-1 text-[10px] text-amber-200/85"><Flame size={11} /> {friend.currentStreak} dias</span>
                    <button type="button" onClick={(event) => openConversation(friend, event.currentTarget)} className="mt-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] text-cyan-100/80 hover:bg-cyan-100/10 focus-visible:outline-2 focus-visible:outline-cyan-200">
                      <MessageCircle size={11} /> {t("social.chat", "Conversar")}
                    </button>
                  </div>
                );
              })}
            </SliderSection>

            <SliderSection
              title={t("social.groups.title", "Grupos")}
              eyebrow={t("social.groups.eyebrow", "FOCO EM BOA COMPANHIA")}
              href="/social?panel=groups"
              sliderRef={groupSliderRef}
              onSliderKeyDown={handleSliderKeyDown}
              onScrollLeft={() => scrollSlider(groupSliderRef, -1)}
              onScrollRight={() => scrollSlider(groupSliderRef, 1)}
              reduced={reduced}
              empty={!loading && groups.length === 0}
              emptyMessage={t("social.groups.emptyMessage", "Ainda não tem grupo por aqui. Crie seu espaço ou explore comunidades para focar junto.")}
              emptyAction={t("social.groups.emptyAction", "Criar ou entrar em grupo")}
            >
              <Link
                href="/social?panel=groups"
                className="panel snap-start flex aspect-square w-[168px] shrink-0 flex-col items-center justify-center gap-3 border-dashed bg-[#0b1b25]/70 text-center transition hover:border-cyan-200/30 focus-visible:outline-2 focus-visible:outline-cyan-200 sm:w-[190px]"
              >
                <span className="grid h-14 w-14 place-items-center rounded-2xl border border-cyan-100/15 bg-cyan-100/[.06] text-cyan-100"><Plus size={25} /></span>
                <span className="text-sm font-semibold text-[var(--text)]">{t("social.createGroup", "Criar grupo")}</span>
                <span className="text-[11px] text-[var(--text-muted)]">{t("social.orJoinGroup", "ou entrar em um grupo")}</span>
              </Link>
              {groups.slice(0, 16).map((group) => (
                <Link
                  key={group.id}
                  href={`/social?panel=groups&group=${group.id}`}
                  aria-label={`Abrir grupo ${group.name}`}
                  className="panel group snap-start relative flex aspect-square w-[168px] shrink-0 flex-col justify-end overflow-hidden border border-white/10 bg-[#102c35] p-4 transition hover:-translate-y-1 hover:border-emerald-200/30 focus-visible:outline-2 focus-visible:outline-cyan-200 sm:w-[190px]"
                  style={group.avatarUrl ? { backgroundImage: `linear-gradient(180deg,rgba(5,15,23,.06),rgba(5,15,23,.94)),url("${group.avatarUrl}")`, backgroundPosition: "center", backgroundSize: "cover" } : undefined}
                >
                  {!group.avatarUrl && <span className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_50%_25%,rgba(54,211,183,.2),transparent_48%),linear-gradient(145deg,#102a3b,#0d322b)] text-6xl" aria-hidden>{group.avatarEmoji || "⚡"}</span>}
                  <span className="absolute inset-0 bg-gradient-to-t from-[#06131c]/95 via-[#06131c]/10 to-transparent" aria-hidden />
                  <span className="relative z-10">
                    <span className="block line-clamp-2 font-semibold text-white">{group.name}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-200/80">
                      <span className="inline-flex items-center gap-1"><UsersRound size={11} /> {group.memberCount} {t("social.members", "membros")}</span>
                      <span className="inline-flex items-center gap-1 text-emerald-200"><Zap size={11} /> {group.focusNowCount ?? 0} {t("social.focusing", "focando")}</span>
                    </span>
                  </span>
                </Link>
              ))}
            </SliderSection>
          </div>

          <section className="panel min-w-0 overflow-hidden border border-emerald-200/[.12] bg-[linear-gradient(155deg,rgba(12,31,43,.98),rgba(8,24,31,.96))]">
            <div className="border-b border-white/[.07] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow muted mb-1">{t("social.lbEyebrow", "RANKING GLOBAL · FOCO DE HOJE")}</p>
                  <h2 className="font-display text-lg font-semibold">{t("social.lbTitle", "Foco do dia")}</h2>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200/10 bg-emerald-200/[.05] px-2 py-1 text-[10px] text-emerald-100/80"><span className={`h-1.5 w-1.5 rounded-full bg-emerald-300 ${reduced ? "" : "animate-pulse"}`} /> {t("social.live", "AO VIVO")}</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                <span className="capitalize">{dateLabel || t("social.loadingDate", "Carregando data...")}</span>
                <span>{t("social.resetsMidnight", "Reseta à meia-noite")} <strong className="ml-1 font-mono text-cyan-100">{countdownText}</strong></span>
              </div>
            </div>

            {leaderboardError && (
              <div role="alert" className="flex items-center justify-between gap-3 px-5 pt-4 text-xs text-amber-200">
                <span>{leaderboardError}</span>
                <button type="button" onClick={() => { void loadLeaderboard(); }} className="shrink-0 rounded-lg border border-amber-200/20 bg-amber-200/[.07] px-2.5 py-1 font-medium text-amber-100 transition hover:bg-amber-200/[.12] focus-visible:outline-2 focus-visible:outline-cyan-200">{t("social.retry", "Tentar novamente")}</button>
              </div>
            )}
            {!leaderboard && !leaderboardError ? (
              <div className="space-y-1 p-3" aria-label="Carregando ranking" aria-busy="true">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2">
                    <span className="h-7 w-7 animate-pulse rounded-lg bg-white/[.05]" />
                    <span className="h-8 w-8 animate-pulse rounded-full bg-white/[.05]" />
                    <span className="h-3 flex-1 animate-pulse rounded bg-white/[.05]" style={{ maxWidth: `${180 - i * 12}px` }} />
                    <span className="h-3 w-14 animate-pulse rounded bg-white/[.05]" />
                  </div>
                ))}
              </div>
            ) : leaderboard && leaderboard.top.length === 0 && !leaderboard.yourPosition ? (
              <div className="grid min-h-64 place-items-center px-6 text-center">
                <div><div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-emerald-200/[.07] text-emerald-100"><Zap size={22} /></div><p className="font-medium">{t("social.lbEmptyTitle", "Ninguém focou ainda hoje. Seja o primeiro!")}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{t("social.lbEmptyBody", "Sua próxima sessão pode inaugurar o ranking.")}</p></div>
              </div>
            ) : (
              <>
                <div className="max-h-[500px] space-y-1 overflow-y-auto p-3" aria-label="Ranking diário de foco">
                  <AnimatePresence initial={false}>
                    {leaderboard?.top.map((entry) => {
                      const isMe = entry.isCurrentUser || (!!currentProfileId && entry.userId === currentProfileId);
                      const entryName = isMe ? (currentDisplayName ?? entry.displayName) : entry.displayName;
                      const entryPhoto = isMe ? (currentPhotoUrl ?? entry.avatarUrl ?? undefined) : (entry.avatarUrl ?? undefined);
                      return (
                      <motion.div
                        key={entry.userId}
                        layout={!reduced}
                        initial={reduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: reduced ? 0 : 0.25 } }}
                        exit={reduced ? undefined : { opacity: 0, transition: { duration: 0.15 } }}
                        className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 ${isMe ? "border-cyan-200/20 bg-cyan-200/[.07]" : "border-transparent hover:bg-white/[.035]"}`}
                      >
                        <RankMark rank={entry.rank} />
                        <Link href={`/perfil/${encodeURIComponent(entry.userId)}`} aria-label={`Abrir perfil de ${entryName}`} className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-cyan-200">
                          <AvatarWithFrame photoUrl={entryPhoto} name={entryName} size={34} equippedDecorationId={isMe ? currentEquippedDecorationId : undefined} />
                        </Link>
                        <Link href={`/perfil/${encodeURIComponent(entry.userId)}`} className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text)] hover:text-cyan-100">
                          {entryName}
                        </Link>
                        {entry.rankTitle && LEVEL_BY_RANK_NAME[entry.rankTitle] ? <LevelBadge level={LEVEL_BY_RANK_NAME[entry.rankTitle]} size="xs" glow={false} className="hidden sm:inline-grid" /> : null}
                        {entry.rankTitle && <span className="hidden shrink-0 rounded-full border border-cyan-100/15 bg-cyan-100/[.06] px-1.5 py-0.5 text-[8px] font-semibold tracking-wide text-cyan-100/80 sm:inline">{entry.rankTitle}</span>}
                        {entry.badge && <span className="hidden shrink-0 rounded-full border border-amber-200/20 bg-amber-200/[.08] px-1.5 py-0.5 text-[8px] font-bold tracking-wide text-amber-100 sm:inline">{entry.badge}</span>}
                        <span className="shrink-0 text-right text-[11px] font-semibold tabular-nums text-emerald-100">{formatFocusTime(entry.totalMinutes)}</span>
                      </motion.div>
                      );
                    })}
                  </AnimatePresence>
                  {leaderboard?.top.length === 0 && leaderboard.yourPosition && !leaderboard.yourPosition.visible && (
                    <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">{t("social.hiddenProfile", "Seu perfil está oculto para outras pessoas.")}</p>
                  )}
                </div>
                {pinnedPosition && (
                  <div className="border-t border-white/[.07] bg-cyan-200/[.045] p-3">
                    <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[.16em] text-cyan-100/65">{t("social.yourPosition", "Sua posição")}{pinnedPosition.visible ? "" : " · " + t("social.private", "privada")}</p>
                    <div className="flex items-center gap-2.5 rounded-xl border border-cyan-100/15 bg-[#0a1c26] px-2.5 py-2">
                      <RankMark rank={pinnedPosition.rank} />
                      <Link href={`/perfil/${encodeURIComponent(pinnedPosition.userId)}`} className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-cyan-200" aria-label="Abrir seu perfil">
                        <AvatarWithFrame photoUrl={currentPhotoUrl ?? pinnedPosition.avatarUrl ?? undefined} name={currentDisplayName ?? pinnedPosition.displayName} size={34} equippedDecorationId={currentEquippedDecorationId} />
                      </Link>
                      <Link href={`/perfil/${encodeURIComponent(pinnedPosition.userId)}`} className="min-w-0 flex-1 truncate text-xs font-semibold text-cyan-50">Você{pinnedPosition.rankTitle && LEVEL_BY_RANK_NAME[pinnedPosition.rankTitle] ? <LevelBadge level={LEVEL_BY_RANK_NAME[pinnedPosition.rankTitle]} size="xs" glow={false} className="ml-1.5 inline-grid align-middle" /> : null}{pinnedPosition.rankTitle ? <span className="ml-1.5 rounded-full border border-cyan-100/15 bg-cyan-100/[.06] px-1.5 py-0.5 text-[8px] font-semibold tracking-wide text-cyan-100/80 align-middle">{pinnedPosition.rankTitle}</span> : null}</Link>
                      <span className="shrink-0 text-right text-[11px] font-semibold tabular-nums text-emerald-100">{formatFocusTime(pinnedPosition.totalMinutes)}</span>
                    </div>
                  </div>
                )}
              </>
            )}
            <div className="flex items-center justify-between gap-2 border-t border-white/[.06] px-5 py-3 text-[10px] text-[var(--text-muted)]">
              <span>{t("social.updatesEvery30", "Atualiza a cada 30 s · top 10")}</span>
              <span className="inline-flex items-center gap-1"><Zap size={11} /> {t("social.focusDone", "foco concluído")}</span>
            </div>
          </section>
        </div>
      </main>
    </AppShell>
  );
}

function SummaryStat({ label, value, icon }: { label: string; value: number | string; icon: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/[.07] bg-[#081927]/55 px-3 py-3">
      <div className="flex items-center justify-between gap-2 text-[9px] font-medium uppercase tracking-[.15em] text-[var(--text-muted)]"><span>{label}</span><span className="text-cyan-200/80">{icon}</span></div>
      <p className="mt-2 text-xl font-semibold tabular-nums text-cyan-100">{value}</p>
    </div>
  );
}

function SliderSection({
  title,
  eyebrow,
  href,
  sliderRef,
  onSliderKeyDown,
  onScrollLeft,
  onScrollRight,
  reduced,
  empty,
  emptyMessage,
  emptyAction,
  children,
}: {
  title: string;
  eyebrow: string;
  href: string;
  sliderRef: React.RefObject<HTMLDivElement | null>;
  onSliderKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onScrollLeft: () => void;
  onScrollRight: () => void;
  reduced: boolean;
  empty: boolean;
  emptyMessage: string;
  emptyAction: string;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <section aria-labelledby={`${title}-heading`}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div><p className="eyebrow muted mb-1">{eyebrow}</p><h2 id={`${title}-heading`} className="font-display text-lg font-semibold">{title}</h2></div>
        <div className="flex items-center gap-2">
          <Link href={href} className="rounded-lg px-2 py-1 text-xs font-medium text-cyan-100/80 hover:bg-cyan-100/[.07] focus-visible:outline-2 focus-visible:outline-cyan-200">{t("social.seeAll", "Ver todos")} <ArrowRight size={12} className="ml-1 inline" /></Link>
          <button type="button" onClick={onScrollLeft} aria-label={`Rolar ${title} para a esquerda`} className="hidden h-8 w-8 place-items-center rounded-full border border-white/[.09] bg-white/[.03] text-[var(--text-muted)] transition hover:text-cyan-100 focus-visible:outline-2 focus-visible:outline-cyan-200 sm:grid"><ArrowLeft size={15} /></button>
          <button type="button" onClick={onScrollRight} aria-label={`Rolar ${title} para a direita`} className="hidden h-8 w-8 place-items-center rounded-full border border-white/[.09] bg-white/[.03] text-[var(--text-muted)] transition hover:text-cyan-100 focus-visible:outline-2 focus-visible:outline-cyan-200 sm:grid"><ArrowRight size={15} /></button>
        </div>
      </div>
      <div
        ref={sliderRef}
        role="region"
        aria-label={`${title} em destaque`}
        tabIndex={0}
        onKeyDown={onSliderKeyDown}
        className={`flex gap-3 overflow-x-auto overscroll-x-contain pb-3 focus-visible:outline-2 focus-visible:outline-cyan-200 ${reduced ? "scroll-smooth" : "scroll-smooth snap-x snap-mandatory"}`}
      >
        {children}
      </div>
      {empty && (
        <div className="panel mt-1 flex flex-col items-start gap-3 border border-white/[.07] bg-[#0a1b28]/55 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-lg text-xs leading-5 text-[var(--text-muted)]">{emptyMessage}</p>
          <Link href={href} className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-cyan-100/15 bg-cyan-100/[.06] px-3 py-2 text-xs font-medium text-cyan-100 hover:bg-cyan-100/[.1] focus-visible:outline-2 focus-visible:outline-cyan-200"><Plus size={14} /> {emptyAction}</Link>
        </div>
      )}
    </section>
  );
}

function RankMark({ rank }: { rank: number }) {
  const medal = rank === 1 ? "from-amber-200/25 to-amber-500/10 text-amber-200 border-amber-100/20" :
    rank === 2 ? "from-slate-200/20 to-slate-400/10 text-slate-200 border-slate-100/20" :
      rank === 3 ? "from-orange-300/20 to-orange-700/10 text-orange-200 border-orange-100/20" :
        "border-white/[.06] bg-white/[.025] text-[var(--text-muted)]";
  return (
    <span className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-lg border bg-gradient-to-br text-[11px] font-bold tabular-nums ${medal}`} aria-label={`Posição ${rank}`}>
      {rank === 1 && <Crown size={10} className="absolute -top-2 -right-1 rotate-12 text-amber-200" aria-hidden />}
      {rank}
    </span>
  );
}
