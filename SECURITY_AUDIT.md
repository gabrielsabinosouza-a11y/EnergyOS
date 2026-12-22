# EnergyOS — Security Audit (White-Box Penetration Test)

**Date:** 2026-12-09 · **Type:** Authorized, read-only white-box audit · **Auditor role:** Senior application security engineer (pentester)
**Scope:** Full Next.js codebase (`src/`, `apps/mobile/src/`, `scripts/`, `migrations/`), 154 API route files / 223 handlers, auth flow, DB access layer, Vercel deployment config, env-var usage, Google Calendar OAuth, Kiwify premium/webhook, git history, local build output, and read-only unauthenticated checks of the deployed API.
**Method:** Source review of every security-sensitive path; per-handler auth/ownership tracing into `src/lib/db/**`; secret-pattern scans of tracked tree, history, and `.next/` build output; git-history archaeology (boolean equality checks only — no secret values are reproduced in this report); live header/status checks against production (unauthenticated GETs only). No destructive requests against production. No exploit scripts were created or left in the repo; PoCs below are descriptions only.
**Supersedes:** The previous `SECURITY_AUDIT.md` (2026-09-03). Where this audit contradicts it, evidence is noted (see SEC-01 note and SEC-04).

> Severity scale: **Critical / High / Medium / Low / Informational**, with a CVSS-style qualitative score per finding.

---

## 1. Executive summary

**Overall risk: HIGH** — driven almost entirely by credential and data exposure in git, not by application-code flaws. The application code itself is unusually disciplined for its size: authentication coverage is near-total, IDOR hygiene is strong, SQL is uniformly parameterized, there are no raw-HTML XSS sinks, tokens are properly verified server-side, and the core economy (focus rewards, check-ins, store, XP-boost, quest claims) is server-computed with atomic idempotency. The exploitable code flaws that remain are concentrated in **legacy compatibility paths** and **coarse group/room authorization**, valued in bounded in-game currency and privacy terms — except for the two Criticals, which are genuine emergencies.

| Severity | Count | IDs |
|---|---|---|
| Critical | 2 | SEC-01, SEC-02 |
| High | 1 | SEC-03 |
| Medium | 6 | SEC-04 … SEC-09 |
| Low | 23 | SEC-10 … SEC-32 |
| Informational | 14 | SEC-33 … SEC-46 |
| **Total** | **46** | |

**Headlines:**

1. **Live production credentials are committed at HEAD** (Neon `DATABASE_URL` with real password + Cloudinary API key/secret in `scripts/setup-vercel-env.sh`, duplicated in `DEBUGGING_GUIDE.md`). Treat both as compromised; rotate today.
2. **Three production database dumps exist in git history**, reachable from `origin/master`, `origin/main`, and `origin/fix/planejamento-views`. Deleting them from HEAD did not remove them. The dumped data must be treated as disclosed.
3. **Uploads use a public unsigned Cloudinary preset** baked into the client bundle — anyone on the internet can write content (and burn quota) on the production Cloudinary account.
4. **Critical dependency CVEs:** `next@16.3.2` carries multiple unauthenticated-RCE advisories (audit fix: 16.5.1, §4); 84 vulnerable packages total, mostly dragged in by AI-agent/Vercel CLIs shipped as runtime dependencies.
5. A handful of bounded-impact logic flaws: a legacy quest endpoint that still trusts client-supplied session data, three group subresources with no membership check, an unenforced group ban, and a "friend-only" profile that returns the full profile to anyone.
6. **No SQL injection, no XSS sink, no SSRF, no body-spread mass assignment, no `alg=none`/local-JWT surface was found** — each is documented with evidence in §7 so the next reviewer knows it was checked.
7. Production (`energyos-tan.vercel.app`) serves the configured security headers; a second, stale public deployment (`energyos.vercel.app`, ~18-day-old cached error build) serves **no** CSP/X-Frame-Options at all (SEC-32).

---

## 2. Findings table

| ID | Title | Sev. | Affected file(s) / route(s) | One-line description |
|---|---|---|---|---|
| SEC-01 | Production credentials committed to git | **Critical** | `scripts/setup-vercel-env.sh:71-72,82`, `DEBUGGING_GUIDE.md:177` | Live Neon DB URL + Cloudinary API secret tracked at HEAD. |
| SEC-02 | Production DB dumps in git history | **Critical** | commits `fa560e4`, `c0ff61a`, `a115287`; branches `origin/*` | Three full DB dumps (incl. user row data) fetchable from remote history. |
| SEC-03 | Public unsigned Cloudinary upload preset | **High** | `src/lib/media.ts:24-36`, `src/app/loja/page.tsx:1312-1320`, `src/app/api/kanban/task-image/route.ts:41-48` | Anyone can upload arbitrary content to the prod Cloudinary account. |
| SEC-04 | Daily-quest progress trusts client session data | Medium | `src/app/api/daily-quests/progress/route.ts:45-75` | POST `sessionData{durationMinutes,isRoomSession}` completes quests with no session verification. |
| SEC-05 | Group achievements/milestones/weekly-quest IDOR | Medium | `src/app/api/groups/[id]/achievements|milestones|weekly-quest/route.ts`; `src/lib/db/group-achievements.ts:176`, `group-milestones.ts:109,202` | Any authenticated user reads private group aggregates; milestone GET triggers unlocks on the victim group. |
| SEC-06 | Group ban (`is_banned`) not enforced | Medium | `src/lib/db/groups.ts:128-134,1415-1422` | `assertMember` ignores `is_banned`; banned members (incl. banned admins) keep read/write/moderation. |
| SEC-07 | Friend-only profile bypass returns full profile | Medium | `src/app/api/social/profile/[id]/route.ts:22-24`, `src/lib/db/social.ts:338-355` | Non-friend fallback returns identical full payload (role, XP, streaks, lifetime focus, banner). |
| SEC-08 | Email verification never sent/enforced; admin scripts key on unverified email | Medium | `src/lib/server-auth.ts:90`; `scripts/seed-admin.mjs:11,36-39`; `scripts/grant-owner.mjs:41-44` | Pre-registration hijack of an admin email + operator script run ⇒ attacker promoted. |
| SEC-09 | Sparse, in-memory-only rate limiting; no CAPTCHA | Medium | `src/lib/rate-limit.ts` (9 of 154 routes wired) | Serverless per-instance limits; profile PATCH, friends, store banner, room actions unlimited. |
| SEC-10 | Arbitrary stored URLs (photo/banner/chat media/avatar) | Low | `src/lib/db/profiles.ts:209-216`, `store.ts:196-202`, `groups.ts:788-791`, `messages.ts:234-238` | Any scheme/host rendered to other users ⇒ phishing links, tracking pixels, ~7 MB data-blob storage. |
| SEC-11 | Legacy habit completions: replay increments + arbitrary dates | Low | `src/lib/db/habits.ts:126-136`, `src/app/api/habits/[id]/completions/route.ts:33-36` | Repeat POST farms `HABITS_COMPLETED` quest; client-chosen past/future dates. |
| SEC-12 | Plain task completion spams mission progress on replay | Low | `src/lib/db/tasks.ts:157-172` | Every `completed=true` increments `TASKS_COMPLETED`; XP itself is deduped. |
| SEC-13 | Google Calendar Premium gating gaps | Low | `src/app/api/calendar/google/connect/route.ts`, `callback/route.ts`, `src/app/api/calendar/events/route.ts:45-69` | Free users can connect; cached events served indefinitely after Premium lapses. |
| SEC-14 | Identity cache keyed by raw token, 5-min TTL ignores token `exp` | Low | `src/lib/server-auth.ts:37-38,61-62,101-105` | Captured token replayable minutes past expiry on same instance; raw tokens in memory keys. |
| SEC-15 | Forgeable `energyos_session` cookie gates pages | Low | `src/lib/auth-context.tsx:12-17`, `src/proxy.ts:56-70` | Constant `1`, no `Secure`/`HttpOnly`; presence-only check (page shells only, APIs unaffected). |
| SEC-16 | Dev-bypass fallback impersonates via header on non-prod | Low | `src/lib/server-auth.ts:130-138` | `x-dev-profile-id` + `AUTH_ALLOW_UNVERIFIED=true` on any non-production deploy = full impersonation. |
| SEC-17 | Password policy client-only; admin-create allows 6 chars | Low | `src/app/(auth)/cadastro/page.tsx:42-49`, `src/lib/db/admin.ts:536-538` | Direct Identity Toolkit signup / mobile context bypass UI policy to Firebase minimum. |
| SEC-18 | OAuth `state` not single-use/session-bound; key reuse; empty-secret forgeable | Low | `src/lib/calendar-oauth-state.ts:11-13,26-36`, `callback/route.ts:20-29` | HMAC key = AES key (or `""` if unset); no nonce/cookie binding at connect. |
| SEC-19 | AES key derivation accepts weak secrets; no AAD/rotation | Low | `src/lib/calendar-crypto.ts:12-18` | Non-32-byte secret silently SHA-256-derived ⇒ brute-forceable refresh tokens if misconfigured. |
| SEC-20 | Calendar disconnect revocation ineffective | Low | `src/lib/calendar-sync.ts:173-185` | Revokes with likely-expired access token in URL query, swallows errors, deletes locally anyway. |
| SEC-21 | `/api/env-info` discloses infra identifiers | Low | `src/app/api/env-info/route.ts:12,18-24` | Any authenticated user learns DB host, Vercel env/URL, Firebase project ID. |
| SEC-22 | Push-subscription upsert overwrites another row's keys | Low | `src/app/api/push-subscriptions/route.ts:28-40` | `ON CONFLICT(endpoint) DO UPDATE` with no `profile_id` condition; endpoint unvalidated. |
| SEC-23 | League-new global reset trigger is `requireAuth`-only | Low | `src/app/api/league-new/route.ts:42-47` | Any user can POST-trigger weekly league reset (impact bounded by conflict guard). |
| SEC-24 | Any focus-room participant can complete the whole room | Low | `src/app/api/focus-rooms/[roomId]/complete/route.ts:18-22` | No host check, inconsistent with host-only end endpoint. |
| SEC-25 | Any group member can pin/unpin any group message | Low | `src/lib/db/groups.ts:1055-1060` | Membership-only check, unlike sender/role checks on edit/delete. |
| SEC-26 | Unchecked cross-user foreign references | Low | `src/lib/db/focus.ts:425-429`, `weekly-plans.ts:164-168`, `kanban.ts:250-253` | `taskId`/`assigneeId` stored without ownership/existence checks (own-row integrity). |
| SEC-27 | LIKE wildcard injection in user search | Low | `src/lib/db/social.ts:66` (`admin.ts:225-228` admin-only) | `q="%"` enumerates users; no `%_\\` escaping/`ESCAPE`. |
| SEC-28 | Unvalidated passthrough fields in several writers | Low | `kanban.ts:221-253`, `weekly-plans-series.ts:303,516-525`, `groups.ts:1232-1252`, `garden` import | Raw `description/labels/icon/due_date` etc. ⇒ 500s instead of 400s, storage abuse. |
| SEC-29 | Premium-link HMAC falls back to hard-coded secret | Low | `src/lib/premium-claim.ts:43-47` | Missing env secrets silently use public constant `"premium-link-dev-secret"`. |
| SEC-30 | Account enumeration (signup + mobile reset) | Low | `src/app/(auth)/cadastro/page.tsx:62-65`, `apps/mobile/src/app/(auth)/forgot-password.tsx:22-26` | Distinct errors reveal whether an email is registered. |
| SEC-31 | Sleep check-in window manipulable via `sleep_time` setting | Low | `src/lib/db/sleep-checkin.ts:86-105`, `settings/route.ts:53` | Set bedtime ≈ now+1h at any hour to open window; ~2 claims/day max. |
| SEC-32 | Stale public deployment without security headers | Low | `https://energyos.vercel.app` (vs prod `energyos-tan.vercel.app`) | ~18-day-old cached build: no CSP/XFO/XCTO/Referrer-Policy; routes 404. Retire domain. |
| SEC-33 | No PKCE in Google OAuth | Info | `src/lib/calendar-sync.ts:57-69,83-89` | Defense-in-depth only (confidential client with secret). |
| SEC-34 | Cron/scheduler secret compares not constant-time (+header quirk) | Info | `src/app/api/scheduler/reminders/route.ts:15-20`, `focus-rooms/cleanup/route.ts:25-32` | `!==` instead of `timingSafeEqual` (correct pattern exists in repo). |
| SEC-35 | Calendar endpoints unrate-limited; forced sync bypasses debounce | Info | `src/app/api/calendar/google/status/route.ts:54-58` | Authenticated quota/CPU burn via repeated forced syncs. |
| SEC-36 | `google_email` stored without `email_verified` check | Info | `src/lib/calendar-sync.ts:97-103` | Display-only today; not used for authz decisions. |
| SEC-37 | Raw Google events retained in plaintext JSON | Info | `src/lib/calendar-sync.ts:448`, migration `2026-12-07-…sql:57` | Full event bodies/descriptions/attendees at rest; consider trimming. |
| SEC-38 | Unvalidated date/enum query params reach PG casts | Info | `src/app/api/calendar/events/route.ts:29-30,51-58` | Malformed `from/to` ⇒ 500 instead of 400 (no injection; bound params). |
| SEC-39 | Focus: 1-min server minimum; wall-clock presence trust | Info | `src/lib/db/focus.ts:337-339,700-706` | Lock-phone-and-wait earns full rewards; by design limitation to note. |
| SEC-40 | Garden import accepts unbounded invented entries | Info | `src/app/api/garden/route.ts:16-26`, `src/lib/db/focus.ts:214-236` | Verified non-exploitable for rewards (`session_id=null` never renders); DB bloat only. |
| SEC-41 | Tracked debug scripts / schema SQL / local docker password | Info | `.tmp-*.mjs` (18 tracked), `energyos-schema.sql`, `docker-compose.yml:9` | Hygiene: remove + ignore; full schema disclosure is low-value to attackers but unnecessary. |
| SEC-42 | Focus reward crediting not atomic with session flip | Info | `src/lib/db/focus.ts:725-735,784,805` | Crash window loses reward (cannot be exploited for gain). |
| SEC-43 | CSP weaknesses in `next.config.ts` | Info | `next.config.ts:7-12` | `unsafe-inline`+`unsafe-eval`, `img-src https:`, LAN `connect-src` shipped to prod. |
| SEC-44 | Kiwify checkout URL gate is `protocol.startsWith("http")` | Info | `src/lib/kiwify-checkout.ts:10` | Operator-env value only; not user input. |
| SEC-45 | Stored `google_event_id` interpolated raw into API URL path | Info | `src/lib/calendar-sync.ts:348,382` | Own-account only; fixed host. |
| SEC-46 | OAuth callback reflects `error` param into redirect query | Info | `src/app/api/calendar/google/callback/route.ts:16-18` | Consumer allowlists to static messages; no XSS/open-redirect. |

---

## 3. Detailed findings

### SEC-01 — Live production credentials committed to git · **Critical (9.8)**

- **Description:** `scripts/setup-vercel-env.sh` contains literal production values: a Cloudinary API key (line 71), Cloudinary API secret (line 72), and a full `DATABASE_URL` with real username/password and Neon host (line 82). The identical `DATABASE_URL` appears in `DEBUGGING_GUIDE.md:177`. Boolean equality checks confirm these match the working credentials in local env files (values deliberately not reproduced here). The script has been tracked since commit `7ef6361`; a full-history scan (`git log --all -p -G neon.tech`) found exactly one distinct non-placeholder DB credential, in these two locations.
- **Why exploitable:** Anyone with read access to the repo (or anyone who obtains a clone, fork, leak, or compromised collaborator account) has unauthenticated, internet-reachable database credentials: full read/write/delete on the production Postgres. The Cloudinary secret additionally grants full control of the media account (list/delete/upload/sign).
- **Attack scenario:** Attacker clones repo at HEAD → extracts `DATABASE_URL` → connects to Neon from anywhere → dumps/edits/deletes all user data, plants an owner/admin row, exfiltrates emails. No exploit code needed — a database client suffices. (PoC: description only; not executed against production.)
- **Affected code:** `scripts/setup-vercel-env.sh:71-72,82`; `DEBUGGING_GUIDE.md:177`. Note on prior audit: the 2026-09-03 audit blamed `.env.example`; that was **not corroborated** — all 13 committed versions of `.env.example` contain only an 8-char placeholder password. The verifiable exposure is the setup script (and guide).
- **Fix:** (1) Rotate the Neon password and Cloudinary API secret **immediately** — assume compromise. (2) Strip literals from the script; read from environment. (3) Purge from history (SEC-02). (4) Audit Neon logs for unknown-source connections. (5) Add gitleaks/truffleHog to CI + pre-commit.
- **Score:** CVSS 9.8 — `AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H`.

### SEC-02 — Production database dumps in git history, reachable from remote branches · **Critical (9.1)**

- **Description:** Three commits added full database dumps containing `COPY` row data for ~100+ tables: `neon-backup.dump` (`fa560e4`), `neon-backup-2026-10-09-11-39-08.dump`, 512 KB binary (`c0ff61a`), and `backups/neon-2026-10-09-09-51-16.dump`, 520 KB binary (`a115287`). They were removed from the `master` tree later, but all three commits remain ancestors of `origin/master`, `origin/main`, and `origin/fix/planejamento-views`, and a local branch `backup-before-secret-cleanup` still contains all three dumps in its tree. Verified: HEAD tree itself is clean of dumps; historical trees are not.
- **Why exploitable:** Git history is immutable by default. Anyone who can fetch the remote (collaborator, fork, CI artifact, leaked clone) can check out any dump commit and recover every user's profile row, email, group membership, calendar events, subscriptions, and economy state as of Oct 2026.
- **Attack scenario:** Disgruntled ex-collaborator or attacker with any repo-read foothold runs `git show <dump-commit>:neon-backup-….dump` and restores the database offline. Credential rotation (SEC-01) does **not** un-disclose this data.
- **Affected code:** Commits `fa560e4`, `c0ff61a`, `a115287`; local branch `backup-before-secret-cleanup`. (Untracked local copies `energyos-neon.dump/.sql` on this workstation are correctly gitignored — `.gitignore:17,58,59` — and are not tracked.)
- **Fix:** Rewrite history with `git filter-repo`/BFG across **all** branches, force-push, delete/expire `backup-before-secret-cleanup`, invalidate old clones by rotating credentials (SEC-01), and assess breach-notification obligations for the dumped user data. Consider whether any password material exists in dumps (Firebase owns passwords, so likely emails/metadata — still personal data).
- **Score:** CVSS 9.1 — historical bulk disclosure of production personal data.

### SEC-03 — Public unsigned Cloudinary upload preset · **High (7.5)**

- **Description:** `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET` and `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` are inlined into the client bundle and used for unauthenticated-by-design direct browser uploads: `src/lib/media.ts:24-36` (`uploadToCloudinary`, routes non-images to the *video* endpoint), `src/app/loja/page.tsx:1312-1320` (banner), and even server-side at `src/app/api/kanban/task-image/route.ts:41-48`. The preset name is also hard-coded in the tracked setup script. `CLOUDINARY_API_SECRET` is never used in `src/` (only name-checked in `env-status`), so signed uploads are available but unused.
- **Why exploitable:** An unsigned preset is, by definition, usable by anyone who can read the page source. The server-side validations in the kanban flow (magic bytes, size, URL pinning) are entirely bypassable by uploading directly to `api.cloudinary.com` with the extracted preset.
- **Attack scenario:** Attacker extracts cloud name + preset from DevTools → uploads arbitrary images/videos (formats per preset dashboard config, unknown from code) directly → burns quota/cost, hosts abusive/illegal content under the project's Cloudinary account (account-suspension and liability risk), and can seed content that the app later renders to users. Combined with SEC-01's leaked API secret, the account is fully controllable.
- **Affected code:** `src/lib/media.ts:24-36`; `src/app/perfil/page.tsx:347`; `src/app/loja/page.tsx:1313`; `src/components/chat/ChatComposer.tsx:166,198`; `src/app/api/kanban/task-image/route.ts:42`.
- **Fix:** Move all uploads behind authenticated server routes using **signed** uploads (`api_key`+timestamp+signature with the server-held secret). If a preset must remain client-side, restrict it hard in the Cloudinary dashboard: image-only formats, max file size, fixed folder, no raw/video, strict transformation limits. Audit Cloudinary usage logs for unknown uploads.
- **Score:** CVSS 7.5 — unauthenticated write access to a production third-party storage account (integrity/cost/content liability).

### SEC-04 — Daily-quest progress trusts client-supplied session data · **Medium (5.3)**

- **Description:** `POST /api/daily-quests/progress` accepts `body.sessionData {durationMinutes, isRoomSession}` and, after clamping duration to 0–120 (`route.ts:48-54`), increments `SESSIONS_COUNT` (+1), `TOTAL_MINUTES` (+duration), and `ROOM_SESSION` (+1) quests (`route.ts:59-74`) with **no focus-session lookup, ownership check, or idempotency key**. The comment at `route.ts:33-37` claims progress is "server-side only" — it is not; the prior client-driven `questId+amount` path was replaced, but the `sessionData` path kept trusting the client. `incrementQuestProgress` (`src/lib/db/daily-quests.ts:571-606`) increments unconditionally. No in-repo client calls this endpoint anymore — it is a dead-but-live legacy path. No rate limit on this route.
- **Why exploitable:** Quest completion pays daily coin/XP rewards via the (correctly idempotent) claim endpoint. The input that gates progress is fabricated by the caller.
- **Attack scenario:** Authenticated user repeats `POST /api/daily-quests/progress {"sessionData":{"durationMinutes":120,"isRoomSession":true}}` until today's quests 1–3 are complete, then claims each reward — daily currency for zero focus. Repeatable every day; scriptable in minutes. Bounded to daily quest rewards, hence Medium. (This partially regresses the 2026-09-03 audit item C2, which claimed this endpoint fixed.)
- **Affected code:** `src/app/api/daily-quests/progress/route.ts:44-75` (verified by direct read).
- **Fix:** Delete the endpoint, or derive progress exclusively from a verified `sessionId` inside `endFocusSession` (which already computes duration server-side — `src/lib/db/focus.ts:686-715`).
- **Score:** CVSS 5.3 — authenticated economy-integrity abuse, low financial ceiling.

### SEC-05 — Group achievements/milestones/weekly-quest IDOR · **Medium (5.3)**

- **Description:** Three group subresource GETs authenticate the caller but never check group membership: `GET /api/groups/[id]/achievements` → `getGroupAchievementsStatus` (`src/app/api/groups/[id]/achievements/route.ts:12-15`; `src/lib/db/group-achievements.ts:176-187` queries by `group_id` only, returning unlock state, weekly minutes, and **current presence counts**); `GET …/milestones` → `getGroupMilestones` (`src/lib/db/group-milestones.ts:109-148`, no membership check — and on read it *triggers* `unlockMilestoneAndAutoCredit(groupId, …)` for the victim group, `group-milestones.ts:120-124`); `GET …/weekly-quest` → `getGroupWeeklyQuest` (`group-milestones.ts:202-252`, likewise runs progress checks). Neighbouring endpoints correctly assert membership (contributions, detail, messages).
- **Why exploitable:** Group IDs are sequential integers. Any authenticated account — free signup takes a minute — can enumerate IDs and read private groups' aggregates and live presence, and can force milestone-unlock side effects on arbitrary groups by simply reading them.
- **Attack scenario:** Attacker iterates group IDs 1…N against the three GETs, harvesting private-group activity/presence patterns and triggering reward unlocks in groups they were never invited to.
- **Affected code:** Routes above; `src/lib/db/group-achievements.ts:176+`; `src/lib/db/group-milestones.ts:109-148,202-252` (verified: no `assertMember`/membership query in either file).
- **Fix:** Add the same membership assertion used elsewhere (`assertMember`, `src/lib/db/groups.ts:128-134`) to all three getters, ideally in the DB layer so future routes inherit it; move unlock side effects off the read path or behind an explicit membership check.
- **Score:** CVSS 5.3 — authenticated IDOR with read + side-effect write on other tenants' groups.

### SEC-06 — Group ban is not enforced · **Medium (5.4)**

- **Description:** `assertMember` (`src/lib/db/groups.ts:128-134`, verified by direct read) checks only that a membership row exists; it ignores `is_banned`. `getMemberRole` likewise. Only message-*sending* (`groups.ts:769-774`) and *inviting* (`:1265-1272`) check `is_banned`. A banned member therefore retains read of detail/messages/pins/achievements, react/pin/edit/delete of own messages, and — critically — a banned **ADMIN** retains moderation: mute and ban/unban actions resolve roles without consulting `is_banned`.
- **Why exploitable:** Moderation that doesn't moderate. A banned user (or a compromised/banned admin account) keeps full access except posting new messages.
- **Attack scenario:** Group owner bans a disruptive admin. The admin can still read everything, pin/unpin, edit/delete messages, mute members, and ban/unban others — including locking roles inverted against the owner — until manually kicked.
- **Affected code:** `src/lib/db/groups.ts:128-134` (`assertMember`), `:1415-1422` role resolution, `:43-49` `canBan` (never sees `isBanned`).
- **Fix:** Enforce `is_banned` inside `assertMember`/`getMemberRole` (or a dedicated `assertActiveMember`) so all consumers inherit it; re-check actor ban state in moderation paths.
- **Score:** CVSS 5.4 — authorization bypass of an explicit security control.

### SEC-07 — Friend-only profile bypass returns full profile · **Medium (5.3)**

- **Description:** `getPublicProfile` requires friendship (`src/lib/db/social.ts:345-349`), but `GET /api/social/profile/[id]` catches that `ForbiddenError` and returns `getBasicPublicProfile` instead (`src/app/api/social/profile/[id]/route.ts:22-24`), which spreads the **same full payload** — achievements, XP, streaks, lifetime focus minutes, banner, role, `lastActiveAt` (`src/lib/db/social.ts:338-343` → `src/lib/db/profile-data.ts:27-49`). Profile IDs are exposed via search/leaderboards, so any authenticated user can fetch any "friend-only" profile. (Email is correctly excluded — see §7.)
- **Why exploitable:** A privacy control that enforces nothing. The two code paths differ only in `isFriend`/`isOwner` flags.
- **Attack scenario:** Attacker enumerates profile IDs (from SEC-27 search or leaderboards) and harvests role (identifying admins/owner for targeted attacks), activity (`lastActiveAt`), and full gamified history for any user who set their profile friend-only.
- **Affected code:** `src/app/api/social/profile/[id]/route.ts:19-31`; `src/lib/db/social.ts:338-355`.
- **Fix:** Make the non-friend payload genuinely minimal (id, display name, handle, photo — as `/api/social/[username]` already does at `social.ts:91-119`), or drop the friendship gate honestly if product intent is public profiles. Never expose `role` to non-privileged viewers.
- **Score:** CVSS 5.3 — authenticated privacy-control bypass.

### SEC-08 — Email verification neither sent nor enforced; admin scripts key on unverified email · **Medium (5.9, conditional)**

- **Description:** Enforcement is opt-in and off by default: `src/lib/server-auth.ts:90` rejects unverified users only if `AUTH_ENFORCE_VERIFIED==="true"` (comment `:86-89` says deliberately disabled; `.env.example:99` templates `false`). No app code calls `sendEmailVerification` anywhere (grep: zero hits in `src/`/`apps/`). Signup creates the account and the unverified email is written to the profile row regardless (`src/app/api/profile/route.ts:11-13` → `src/lib/db/profiles.ts:159-168`, upsert keyed on `id` only). Admin scripts then key purely off the stored email string: `scripts/seed-admin.mjs:11,36-39` promotes **all** rows matching a hard-coded email; `scripts/grant-owner.mjs:41-44` picks one matching row with unordered `limit 1`.
- **Why exploitable:** Firebase permits one account per email, so whoever registers an address first owns it. If an attacker registers the operator/admin's email before the real person does, profile bootstrap stores the attacker's row under that email; the next time an operator runs a seed/grant script, the attacker's row is promoted — and the real owner is locked out ("email already in use").
- **Attack scenario:** Pre-register `owner@…` (or the seeded admin email) in Firebase → trigger profile creation → wait for / induce script run → attacker row becomes admin/owner. General impersonation in admin search/display works with any squatted email.
- **Mitigations present (why not High):** Owner self-heal (`profiles.ts:266-269`) and premium claim (`src/app/api/premium/claim/route.ts:14-18`) both require *verified* email. Exploitation needs the pre-registration window plus an operator script run.
- **Affected code:** `src/lib/server-auth.ts:86-92`; `src/lib/db/profiles.ts:159-168`; `scripts/seed-admin.mjs`; `scripts/grant-owner.mjs`.
- **Fix:** Send verification email at signup; do not persist/trust email for privileged keying until `emailVerified`; bind admin scripts to profile ID/UID, never email; set `AUTH_ENFORCE_VERIFIED=true` in production (or fix code so verification is the default).
- **Score:** CVSS 5.9 conditional — account-takeover-adjacent, requires pre-registration + operator action.

### SEC-09 — Sparse, in-memory-only rate limiting; no CAPTCHA · **Medium (5.3)**

- **Description:** The only limiter is `src/lib/rate-limit.ts`: a module-level `Map`, fixed-window, per-profile keying (no IP keying, no unauthenticated keying possible), docstring acknowledging per-instance limits. No Upstash/Redis anywhere. It is wired on exactly **9 of 154 route files** (verified by grep): `focus` POST (30/min), `checkins` POST (10/min), DM send ×2 (20/min), group messages (30/min), focus-room create (10/min), kanban task-image (12/min), `recap` (30/h), social search (30/min). Not wired: profile PATCH (accepts ~7 MB data URLs), store banner POST, friend requests, group creation, all focus-room actions incl. start, habit/task completions, garden POST, sleep check-in, push subscriptions, premium checkout-started, every calendar route (SEC-35). Login/signup/reset have no server routes (Firebase client only) and there is **no CAPTCHA/Turnstile anywhere in `src/`** — credential-stuffing resistance rests entirely on Firebase defaults.
- **Why exploitable:** On serverless, per-instance in-memory counters reset on cold starts and shard across instances, so even the wired limits are soft. The unwired write surfaces allow unbounded spam/abuse loops (friend-request floods, giant profile writes, room-action spam).
- **Attack scenario:** Botnet of free accounts hammers friend-request/group-creation/profile-PATCH endpoints; or credential-stuffing against Firebase sign-in with no bot wall in front of the app.
- **Affected code:** `src/lib/rate-limit.ts:15,31-63`; coverage gaps enumerated above. (Good exception: premium claim-linking uses DB-persisted limits — `src/lib/db/subscriptions.ts:489-495`.)
- **Fix:** Back limiting with Redis/Upstash (or Vercel WAF rate rules) keyed by profile **and** IP; wire every state-changing route, prioritizing profile PATCH, banner, friends, rooms, completions, calendar; add CAPTCHA/bot protection to signup/login/reset forms; verify Firebase Auth throttling/password-policy settings in Console.
- **Score:** CVSS 5.3 — platform-wide abuse enabler.

### SEC-10 — Arbitrary stored URLs rendered to other users · **Low (4.3)**

- **Description:** Server-side scheme/host allowlists exist only for kanban/habit icons. Elsewhere only length is checked: profile photo accepts any string ≤2000 chars or any `data:image/*` up to 9.4M chars (~7 MB, **including `data:image/svg+xml`**) (`src/lib/db/profiles.ts:209-216`, verified); banner length-only (`src/lib/db/store.ts:196-205`); DM/group `mediaUrl` trimmed/length-only (`src/lib/db/groups.ts:788-791`, `messages.ts:234-238`); group avatar update path any URL ≤2000 (`groups.ts:1191-1204`). Sinks: DOCUMENT messages render as clickable `<a href={mediaUrl} target="_blank">` (`src/components/chat/ChatThread.tsx:530-534`); photos/banners/avatars as `<img src>` (`avatar.tsx:168-170`, `profile-banner.tsx:12-15`, `groups-full.tsx:825-827`) and one CSS `backgroundImage: url("…")` interpolation (`social-home.tsx:226`).
- **Why exploitable (bounded):** React 19 neutralizes `javascript:` hrefs (`sanitizeURL`), `data:image/svg+xml` in `<img>` is inert, and top-level `data:text/html` navigation is browser-blocked — so this is **not** script execution. Residual risk is real: victim-click phishing (`https://attacker…` document links presented inside trusted chat), third-party tracking-pixel GETs in every viewer's browser (CSP permits `img-src https:`, SEC-43), and ~7 MB data blobs stored in text columns and re-served in profile/group payloads to all viewers.
- **Attack scenario:** Authenticated user sends a group DOCUMENT message with `mediaUrl` pointing to a credential-phishing page styled as a "shared file"; members click inside the app context. Separately, a 7 MB `data:` photo is re-served on every profile view, multiplying egress/storage.
- **Affected code:** Writers and sinks above. Correct pattern to copy: `src/lib/db/kanban.ts:15-26` (pins to `https://res.cloudinary.com/{cloud}/image/upload/…`).
- **Fix:** Server-side allowlist mirroring kanban (Cloudinary host; Google photo hosts for avatars); restrict `data:` to `data:image/(png|jpeg|webp)` with sane size cap; reject `javascript:`/`data:text` everywhere; enforce `rel="noopener"` (already `noreferrer`).
- **Score:** CVSS 4.3 — phishing/tracking/storage abuse; no script execution.

### SEC-11 — Legacy habit completions: replay increments + arbitrary dates · **Low (4.3)**

- **Description:** `setHabitCompletion` (`src/lib/db/habits.ts:126-136`) INSERTs with `ON CONFLICT DO NOTHING` but then **unconditionally** calls `recordMissionProgress(…,"HABITS_COMPLETED",{incrementBy:1, questDate: todayIso()})` even when the insert was a no-op replay. The route also accepts an arbitrary client `date` (only format-checked, `habits.ts:126`); past/future dates are stored. No direct XP/coins here — impact is farming the `HABITS_COMPLETED` daily quest + polluting history. (The main daily-tasks system is correctly guarded — §7.)
- **Attack scenario:** Repeat `POST /api/habits/{own-id}/completions {"completed":true,"date":"2030-01-01"}` to max today's quest, then claim.
- **Fix:** Force `todayIso()` server-side (as check-ins do); increment mission progress only when the insert actually created a row (`rowCount=1`).
- **Score:** CVSS 4.3 — bounded daily-reward farming.

### SEC-12 — Plain task completion spams mission progress on replay · **Low (4.3)**

- **Description:** `setTaskCompleted` (`src/lib/db/tasks.ts:157-172`) sets `completed_at=now()` unconditionally and increments `TASKS_COMPLETED` whenever `completed=true`, with no was-completed check and no transaction (`src/app/api/tasks/[id]/complete/route.ts:30-33`). XP is safe (`awardTaskXP`→`creditXP` dedupes via ledger unique index, `xp.ts:63-73`); mission progress is not.
- **Attack scenario:** Repeat `POST /api/tasks/{own-id}/complete {"completed":true}` → completes `TASKS_COMPLETED` quest → claim once/day.
- **Fix:** Only increment on false→true transition within a transaction/`FOR UPDATE` (pattern already used by daily-tasks).
- **Score:** CVSS 4.3.

### SEC-13 — Google Calendar Premium gating gaps · **Low (4.3)**

- **Description:** `POST /api/calendar/google/connect` requires auth only — no entitlements check (`connect/route.ts:14-38`); the OAuth callback verifies signed state, stores tokens, and fires `runSync` with no Premium check at the route (`callback/route.ts:23-32`). Mitigating: `runSync` itself refuses for non-Premium (`src/lib/calendar-sync.ts:473-476`), so a never-Premium user gets no synced data. Separately, `GET /api/calendar/events` gates the *sync trigger* on `canSyncGoogleCalendar` but returns the `external_calendar_events` cache **regardless** (`events/route.ts:37,45-69`).
- **Attack scenario:** Subscribe briefly → connect + sync → let Premium lapse → cached Google calendar remains readable via `/api/calendar/events` indefinitely (stale, never refreshed). Free users can also pre-link tokens so a later subscription silently activates sync without fresh consent. A banned user holding a ≤10-min-old state could re-link in that window (callback never consults the account gate).
- **Fix:** Check entitlements in connect (and ideally callback); return empty events when `!canSync`; consult `assertAccountUsable` in callback.
- **Score:** CVSS 4.3 — entitlement/revenue bypass, self-account data only.

### SEC-14 — Identity cache keyed by raw token, TTL ignores token expiry · **Low (3.8)**

- **Description:** `src/lib/server-auth.ts:37-38,61-62,101-105` (verified): verified identities cached in a `Map` keyed by the **raw bearer token string** for a fixed 5 minutes; the token's own `exp` is never read (validation is delegated to Google, which is sound). Eviction caps at 500 entries.
- **Why exploitable:** A token captured near its 1-hour expiry replayed on the same instance can be accepted minutes past expiry; Firebase-side disable/password-change is not observed during the cache window. (DB ban/delete *is* re-checked per request at `server-auth.ts:156-168,210`, limiting impact.) Raw tokens in process memory widen exposure in memory-dump scenarios.
- **Fix:** Key cache by SHA-256(token); cap TTL at token `exp`; don't cache tokens near expiry.
- **Score:** CVSS 3.8 — session-lifetime hardening.

### SEC-15 — Forgeable `energyos_session` cookie gates pages · **Low (3.5)**

- **Description:** The cookie value is the constant `1`, set from JS with `SameSite=Lax` but **no `Secure` and not `HttpOnly`** (`src/lib/auth-context.tsx:12-17`). `src/proxy.ts:56-70` (verified) lets any request through protected *pages* if the cookie is merely present; the protected list (`src/lib/route-access.ts:1-19`) even omits `/planner`, `/social`, `/premium`. `/social` page itself performs no auth check and renders shells whose APIs still 401.
- **Impact:** Anyone can set `energyos_session=1` and load page shells — **no data exposure**, because every data API requires a valid Bearer token (§7). The risk is a misleading "session" mechanism and plaintext-cookie leakage over HTTP. Severity Low by design of the surrounding controls.
- **Fix:** Treat explicitly as a UX hint (document it), or replace with a signed `HttpOnly; Secure` cookie; add missing routes if the gate is kept.
- **Score:** CVSS 3.5 — defense-in-depth confusion, no data impact.

### SEC-16 — Dev-bypass fallback impersonates via header on non-prod deploys · **Low (4.3, conditional)**

- **Description:** Primary dev bypass requires `NODE_ENV==="development"` + `DEV_AUTH_BYPASS==="true"` + valid `DEV_PROFILE_ID` (`src/lib/server-auth.ts:115-122`). The fallback (`:130-138`, verified) needs only `AUTH_ALLOW_UNVERIFIED==="true"` (templated `true` in `.env.example:103`) and `NODE_ENV!=="production"`; then the `x-dev-profile-id` header alone — any string ≤128 chars parseable as a profile ID (`src/lib/db/validation.ts:45-54`) — impersonates any profile with no token at all.
- **Why exploitable:** Safe in production (`NODE_ENV=production` kills both paths). But a staging/preview deployment actually running non-production `NODE_ENV` with the templated flag is fully impersonable with one header. Local `.env`/`.env.local` indeed run `NODE_ENV=development`.
- **Fix:** Restrict fallback to `NODE_ENV==="development"` only; fail startup if bypass flags are set outside local dev; remove `AUTH_ALLOW_UNVERIFIED=true` from `.env.example`.
- **Score:** CVSS 4.3 conditional on misconfiguration — severity escalates to Critical on an affected staging deploy holding prod data.

### SEC-17 — Password policy is client-side only · **Low (3.7)**

- **Description:** Web/mobile UIs enforce 8+ chars/letter/digit client-side (`cadastro/page.tsx:42-49`, mobile `sign-up.tsx:10-16`); the server-side admin-create path requires only 6 chars (`src/lib/db/admin.ts:536-538`) and posts directly to Identity Toolkit `accounts:signUp` (`admin.ts:544-549`) — the same public endpoint (public API key, `server-auth.ts:53,65`) any unauthenticated caller can use to bypass UI policy down to Firebase's minimum. No CAPTCHA/password-policy config exists in code; Firebase Console settings are not in the repo (unverifiable here).
- **Fix:** Set a real password policy in Firebase Console (length, breach screening); require ≥8 in admin-create; display Firebase policy errors generically.
- **Score:** CVSS 3.7 — weakens credential hygiene at the margins; Firebase throttling still applies.

### SEC-18 — OAuth `state`: signed/expiring, but not single-use or session-bound; secret reuse; empty-secret forgeable · **Low (4.0)**

- **Description:** Good parts: HMAC-SHA256 over `profileId.exp`, 10-min expiry, `timingSafeEqual` (`src/lib/calendar-oauth-state.ts:19-36`, verified); issuance requires an authenticated user. Gaps: no nonce/single-use store and no binding to the initiating browser session (no cookie set at connect; callback is an unauthenticated top-level GET). Key management: state secret = `GOOGLE_TOKEN_ENC_KEY ?? KIWIFY_WEBHOOK_TOKEN ?? ""` (`calendar-oauth-state.ts:11-13`) — the AES encryption key doubles as the HMAC key, with a cross-feature fallback, and `??` means an empty-string enc key does **not** fall back. The callback never checks `oauthStateSecretConfigured()`; with **both** env vars unset, `verifyOAuthState` HMACs with the known empty key, letting an attacker forge a state binding *their* Google account to a victim `profileId` (connect is blocked when unset, but callback verification alone is forgeable — fail-open on misconfiguration).
- **Why exploitable (bounded):** Replay is bounded by Google's single-use `code` and the 10-min state; injecting an attacker's state+code into a victim browser links the *attacker's* Google account to the *attacker's* profile (profileId comes from state), not a takeover. Realistic worst cases: forced-link/calendar pollution among attacker-controlled accounts, racing an intercepted callback URL.
- **Fix:** Dedicated state secret (fail closed when unset, in callback too); short-lived `HttpOnly` nonce cookie at connect; prefer `||` over `??` or require the dedicated secret; consider PKCE (SEC-33).
- **Score:** CVSS 4.0 — OAuth CSRF hardening gap, conditional empty-secret forgery.

### SEC-19 — AES-GCM key handling silently accepts weak keys; no AAD or rotation · **Low (3.7, configuration-conditional)**

- **Description:** The primitive is correct (fresh `randomBytes(12)` IV per message, 16-byte tag stored/verified, generic format `iv|tag|ct` — `src/lib/calendar-crypto.ts:22-38`, verified). But `:12-18` accepts **any** non-32-byte secret by SHA-256-deriving it: a short/guessable `GOOGLE_TOKEN_ENC_KEY` quietly becomes a brute-forceable key despite docs mandating 64 hex chars (`.env.example:207-209`). No AAD binds ciphertext to `profile_id` (row-swapped ciphertexts would decrypt under the wrong profile — requires DB-write primitive). Single env key, no versioning/rotation path.
- **Attack scenario:** DB leak (see SEC-01/02) + weak/guessable env key ⇒ offline decryption of every stored Google refresh token.
- **Fix:** Reject non-64-hex keys at startup; add AAD = profileId; plan key versioning/rotation; verify production key entropy (unverifiable from repo).
- **Score:** CVSS 3.7 with a strong key; near-irrelevant if the key is 32 random bytes, serious if not.

### SEC-20 — Calendar disconnect revocation is best-effort with expired token in URL · **Low (3.5)**

- **Description:** `src/lib/calendar-sync.ts:173-185` revokes using the stored **access** token (`?token=` in URL query), catches and swallows all errors, then deletes local rows regardless. It never refreshes first (`validAccessToken`, `:204-236`), and access tokens live ~1h, so revocation commonly no-ops while the UI confirms disconnection. Server-side copies *are* deleted (server can no longer use the grant — this part works); the Google-side authorization may persist until manual revocation, and the access token in a URL risks log capture.
- **Fix:** Refresh-then-revoke (preferably the refresh token, POST body); surface revocation failure to the user.
- **Score:** CVSS 3.5 — user-expectation/privacy hygiene.

### SEC-21 — `/api/env-info` discloses infrastructure identifiers · **Low (3.5)**

- **Description:** `GET /api/env-info` requires auth but returns `nodeEnv`, `vercelEnv`, `vercelUrl`, DB **host** (no credentials — `src/app/api/env-info/route.ts:5-9,12,18-24`, verified), and Firebase project ID to *any* logged-in user. The sibling `/api/env-status` correctly requires admin.
- **Fix:** Admin-gate it like `env-status`, or remove in production.
- **Score:** CVSS 3.5 — fingerprinting aid.

### SEC-22 — Push-subscription upsert overwrites another row's keys · **Low (3.5)**

- **Description:** `POST /api/push-subscriptions` takes `endpoint/p256dh/auth/deviceName` with presence-only checks, then `INSERT … ON CONFLICT (endpoint) DO UPDATE SET p256dh/auth/…` with **no `profile_id` condition** (`src/app/api/push-subscriptions/route.ts:28-40`). Anyone who learns a victim's (long, unguessable) endpoint string can rotate its keys ⇒ push DoS for that device. Dormant escalation: no server-side sender fetches `endpoint` anywhere today, so there is **no current SSRF**; if a Web-Push sender is added, this becomes server-side fetch of an attacker-controlled URL. Non-string JSON values also reach `pg` unvalidated (500s).
- **Fix:** Scope conflict update with `WHERE push_subscriptions.profile_id = EXCLUDED.profile_id` (or reject cross-profile conflicts); validate endpoint URL shape (https) and key lengths/types.
- **Score:** CVSS 3.5.

### SEC-23 — League-new global reset trigger is `requireAuth`-only · **Low (3.1)**

- **Description:** `POST /api/league-new` calls `runWeeklyLeagueReset` with only `requireAuth` (`src/app/api/league-new/route.ts:42-47`; comment says "admin/cron"). Impact is small: the reset only processes overdue weeks with `reset_at IS NULL` and is conflict-guarded (`src/lib/db/league-new.ts:226-240`), and GET handlers trigger the same lazy rollover anyway.
- **Fix:** Require admin or cron secret for the explicit POST trigger.
- **Score:** CVSS 3.1 — hardening.

### SEC-24 — Any focus-room participant can complete the whole room · **Low (3.5)**

- **Description:** `POST /api/focus-rooms/[roomId]/complete` → `completeFocusRoom(roomId)` with no caller parameter (`src/app/api/focus-rooms/[roomId]/complete/route.ts:18-22` → `src/lib/db/focus-rooms.ts:1186-1208`), inconsistent with the host-only end endpoint (`src/app/api/focus-rooms/[roomId]/route.ts:76-81`).
- **Attack scenario:** A participant force-completes a shared room session early, affecting others' rewards/presence. (Rewards themselves remain server-computed and duration-gated.)
- **Fix:** Host-only (or explicit participant-consent) completion.
- **Score:** CVSS 3.5.

### SEC-25 — Any group member can pin/unpin any group message · **Low (3.1)**

- **Description:** `toggleGroupMessagePin` asserts only membership (`src/lib/db/groups.ts:1055-1060`), unlike edit/delete which check sender/role (`:949-954,986-992`).
- **Attack scenario:** Regular (or banned — SEC-06) member removes the owner's pins / pins junk; moderation friction, no data loss.
- **Fix:** Restrict pinning to message author + OWNER/ADMIN.
- **Score:** CVSS 3.1.

### SEC-26 — Unchecked cross-user foreign references · **Low (3.1)**

- **Description:** Focus-session `taskId` is inserted without ownership check (`src/app/api/focus/route.ts:44-45` → `src/lib/db/focus.ts:425-429`; contrast `roomId`, participation-checked at `focus.ts:345-351`); weekly-plan `taskId` likewise (`src/lib/db/weekly-plans.ts:164-168`; `categoryId` *is* checked); Kanban `assigneeId` stored verbatim (`src/lib/db/kanban.ts:250-253`).
- **Impact:** Own-row integrity only (no cross-user read/write demonstrated): dangling/misleading references, UI confusion, potential future info-leak if renderers resolve names for arbitrary IDs.
- **Fix:** Validate referenced IDs belong to the caller (tasks) or exist (assignees) at write time.
- **Score:** CVSS 3.1.

### SEC-27 — LIKE wildcard injection in user search · **Low (3.7)**

- **Description:** `searchUsers` builds `` `%${q}%` `` without escaping `%`, `_`, `\` and with no `ESCAPE` clause (`src/lib/db/social.ts:34,55-66`); length ≤80 is the only bound. `q="%"` enumerates users (limit 20); underscore patterns act as single-char wildcards. Returned fields exclude email (`social.ts:70-84`), so impact is enumeration beyond intended substring search. Same pattern in admin-only search (`src/lib/db/admin.ts:225-228`) — Info there since admins can already list users.
- **Fix:** Escape `%_\\` and add `ESCAPE '\'`; keep result limits.
- **Score:** CVSS 3.7 — enumeration enabler (feeds SEC-07).

### SEC-28 — Unvalidated passthrough fields in several writers · **Low (3.5)**

- **Description:** Multiple DB writers push client values without type/length checks (validation is hand-rolled; no Zod — see §7): Kanban update `description/position/labels/due_date/assignee_id` raw (`src/lib/db/kanban.ts:221-253`; title/status/priority/category *are* validated); weekly-plan series `iconType/iconValue/color/note/reminderOffsetMin` raw (`weekly-plans-series.ts:303,516-525`; no note-length cap unlike legacy plans' `NOTE_MAX=1000`; `endCount` no upper bound); group-details update `description` uncapped, `avatarEmoji` without the create-path allowlist, `isPublic` raw (`groups.ts:1232-1252` vs create `:332-333` exact-set check) — owner-only, so self-inflicted; garden import entries unbounded (`focus.ts:214-236`, see SEC-40). Several handlers `.trim()` cast-but-unchecked values ⇒ `TypeError` ⇒ generic 500 (`src/lib/http.ts:140`) instead of 400 anywhere based on SEC-28's fields.
- **Impact:** Robustness/UX (500s), storage abuse within own account, format inconsistency. No injection (all bound parameters).
- **Fix:** Route all writers through `src/lib/db/validation.ts` parsers (`parseTitle/parseEnum/parseNumber/parseDate`, caps); return 400 on type confusion.
- **Score:** CVSS 3.5.

### SEC-29 — Premium-link HMAC falls back to a hard-coded secret · **Low (4.3, conditional)**

- **Description:** `hashClaimCode` uses `PREMIUM_LINK_CODE_SECRET ?? KIWIFY_WEBHOOK_TOKEN ?? "premium-link-dev-secret"` (`src/lib/premium-claim.ts:43-47`, verified). The Kiwify webhook fails closed without its token, but claim request/verify never check secret presence. Practical risk is limited (code emailed to buyer inbox; 5-attempt cap `subscriptions.ts:588-601`; 10-min TTL; request rate limits), but a misconfigured production deploy silently hashes with a publicly-known secret, letting anyone who knows (profileId, email) brute-force the 6-digit code space offline against a leaked hash table — online guessing remains capped.
- **Fix:** Throw/fail closed when no secret is configured outside dev (pattern already used by the webhook and calendar crypto).
- **Score:** CVSS 4.3 conditional on misconfiguration.

### SEC-30 — Account enumeration via signup and mobile password-reset errors · **Low (3.7)**

- **Description:** Web signup distinguishes existing accounts: "E-mail já cadastrado." for `auth/email-already-in-use` (`src/app/(auth)/cadastro/page.tsx:62-65`; same mobile `apps/mobile/src/auth/context.tsx:54-55`). Mobile reset shows an error for Firebase `user-not-found` (`forgot-password.tsx:22-26` via `context.tsx:50-53`) vs success text for existing emails (`:53-56`). Contrast (correct): web reset suppresses this (`login/page.tsx:146-150`), web/mobile login errors are generic.
- **Attack scenario:** Unauthenticated probing learns which emails are registered — feeds credential stuffing (SEC-09) and SEC-08 pre-registration.
- **Fix:** Unify messages; treat reset "user-not-found" as success client-side (as web already does); enable Firebase email-enumeration protection in Console (unverifiable from repo).
- **Score:** CVSS 3.7.

### SEC-31 — Sleep check-in window manipulable via `sleep_time` setting · **Low (3.1)**

- **Description:** The claim window derives from user-controlled `user_settings.sleep_time` (`src/lib/db/sleep-checkin.ts:86-105`); `PUT /api/settings` accepts any valid time with no change-frequency restriction. The claim re-validates the window server-side (`:211-222`) — the clock isn't trusted — but the user can set bedtime ≈ now+1h at **any hour** to open the window immediately, and by switching settings claim both a "yesterday" (wrap) and a "today" instance within hours (max ~2 claims/day ≈ 30 coins/40 XP extra). Replay within one instance is correctly blocked (unique constraint + rowCount gate, `:225-234`).
- **Fix:** Rate-limit `sleep_time` changes; anchor window to a server-side plausible range or first-set value.
- **Score:** CVSS 3.1 — bounded economy drip.

### SEC-32 — Stale public deployment serving no security headers · **Low (3.7)**

- **Description:** Live read-only checks (2026-12-09): `https://energyos.vercel.app/login` returns 200 with **only** `Strict-Transport-Security` — no CSP, `X-Frame-Options`, `X-Content-Type-Options`, or `Referrer-Policy` — despite `next.config.ts:65-80` defining them. `GET /` returns a cached (age ≈18 days) 307 error page; `GET /api/env-info` returns 404 (route absent in that build). The current production build on `https://energyos-tan.vercel.app` serves all configured headers and correctly 401s unauthenticated `/api/env-info` (verified live). Conclusion: `energyos.vercel.app` is an old deployment (likely pre-headers fix) still publicly reachable.
- **Why it matters:** A stale, headerless copy resurrects any defects fixed since its build (clickjacking on its login/settings surfaces, old JS with known bugs), and splits operator attention.
- **Fix:** Retire/redirect the stale domain in Vercel (domains settings), redeploy HEAD to prod, and re-verify headers on every public hostname. Confirm which domain is canonical in DNS/Play Store links.
- **Score:** CVSS 3.7 — hygiene with real clickjacking exposure on the stale host.

### SEC-33 — No PKCE in Google OAuth flow · **Informational**

`src/lib/calendar-sync.ts:57-69` builds the auth URL without `code_challenge`; exchange sends no verifier (`:83-89`). Not required for a confidential web-server client holding a client secret, and the redirect URI must match Google's registered value — defense-in-depth only. Also validate `GOOGLE_REDIRECT_URI` is HTTPS (except localhost) at startup (`:50-59` currently checks non-emptiness only).

### SEC-34 — Cron/scheduler secrets compared with `!==` (+ header quirk) · **Informational**

`src/app/api/scheduler/reminders/route.ts:15-20` and `src/app/api/focus-rooms/cleanup/route.ts:25-32` use plain string comparison. Network timing exploitation is impractical; the correct `timingSafeEqual` pattern already exists in `src/lib/kiwify-webhook.ts:42-51`, `calendar-oauth-state.ts:33-35`, `premium-claim.ts:60-62`. Quirk: `x-scheduler-secret` values are compared against the `Bearer `-prefixed string, so a raw secret in that header never matches (fail-closed functional bug). Both endpoints are otherwise fail-closed on missing/empty secrets; unauthenticated scheduler GET returns only `{status,timestamp}` (`:238-243`). Fix whenever touched.

### SEC-35 — No rate limiting on calendar endpoints; forced sync bypasses debounce · **Informational**

A limiter exists but is unused on any calendar route. `POST /api/calendar/google/status` `sync` calls `runSync(…, {force:true})`, bypassing the 90s debounce in `maybeSync` (`calendar-sync.ts:504-512`); each run can pull up to 2500 events. An authenticated Premium user can burn Google quota/server CPU with repeated forced syncs. Add the standard limiter (SEC-09 fix covers it).

### SEC-36 — `google_email` stored/displayed without `email_verified` check · **Informational**

`src/lib/calendar-sync.ts:97-103` takes `email` from userinfo if the fetch succeeds, ignoring any verified claim; stored (`:138-143`) and shown in status/events. It is **not** used for authz or account-linking decisions (linking is by signed-state profileId; completing Google consent is itself proof of control), so impact is display integrity only.

### SEC-37 — Full raw Google calendar events retained in plaintext · **Informational**

Pull window ±1 year, `maxResults=2500`; `raw = JSON.stringify(ev)` persisted to `external_calendar_events.raw` including descriptions/attendees (`calendar-sync.ts:396-402,448`). Tokens are encrypted; calendar *content* is not — inherent to the feature, but note the DB-leak privacy scope (compounds SEC-01/02) and consider trimming `raw` to needed fields + retention limits.

### SEC-38 — Unvalidated date/enum query params reach Postgres casts · **Informational**

`GET /api/calendar/events` binds raw `from/to` as `$2::date/$3::date` with no `parseDate` (`src/app/api/calendar/events/route.ts:29-30,51-58`) ⇒ malformed input yields pg cast error → generic 500 instead of 400. Several `period` params are cast `as Period` without `parseEnum` (downstream defaults to all-time). No SQL impact (bound parameters); robustness only.

### SEC-39 — Focus: 1-minute server minimum; wall-clock presence trust · **Informational**

Server accepts `targetDurationMinutes` 1–120 (`src/lib/db/focus.ts:337-339`) though the picker minimum is 10 (`src/lib/focus-duration.ts:9`). A 1-min session completed at ≥57s pays 1 XP (coins 0 below 10 min) and qualifies the streak day ("any ≥1 min session counts"). Repeated 1-min sessions farm session-count quests quickly. Presence: reward duration is server wall-clock elapsed (`focus.ts:700-706`); away-detection fires only if the client reports `app_state:"away"` — locking the phone for the target duration earns full rewards. Inherent design limitation (same class as every timer app); align server minimum with product intent (10 min) if 1-min farming is unwanted. **The historical 0-minute bug is fixed** (§7).

### SEC-40 — Garden import accepts unbounded invented entries · **Informational**

`POST /api/garden` has no array-size cap; `importGardenEntries` accepts unbounded `durationMinutes`/`reward`, arbitrary (incl. future) `plantedAt`, unlimited invented `legacyKey`s (`src/lib/db/focus.ts:214-236`). **Verified non-exploitable for rewards:** `getGardenEntries` inner-joins `focus_sessions`, and imported rows have `session_id=null`, so they never render or count. Impact: self-profile DB bloat only. Cap anyway.

### SEC-41 — Tracked debug scripts, schema dumps, local docker password · **Informational**

18 `.tmp-*`/`*.tmp.mjs` debug harnesses are tracked in the repo root (e.g. `.tmp-get-apikey.mjs` enumerates bundle/env keys; `.tmp-check-dashboard.mjs` forges dev users) — remove from tracking and gitignore `.tmp-*`. 59 `.sql` files are tracked despite `.gitignore:58` (`*.sql`; exceptions `:67-68` reference a nonexistent `db/`) — content-verified schema/seed only at HEAD (no `COPY` row data; `energyos-schema.sql` discloses full schema, low value). `docker-compose.yml:9` hard-codes a local-only Postgres password. None exploitable remotely; all unnecessary surface.

### SEC-42 — Focus reward crediting not atomic with session flip · **Informational**

`endFocusSession` flips `ended_at` atomically (`focus.ts:725-735`) but credits XP/coins afterwards, outside a transaction. A crash in between loses the reward permanently (replay returns stored values via the early return, `:673-684`). Cannot be exploited for gain (single flip winner; `creditXP` ledger-deduped) — reliability note only.

### SEC-43 — CSP weaknesses in `next.config.ts` · **Informational**

Positives (verified live on prod domain): `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, HSTS preload, `nosniff`, `X-Frame-Options: DENY`, strict referrer, permissions-policy. Gaps: `script-src 'unsafe-inline' 'unsafe-eval'` (`:7`) largely disables CSP as an XSS backstop (amplifies SEC-10 class issues if a sink ever appears); `img-src 'self' data: blob: https:` and `media-src https:` (`:9,11`) allow any https host; `connect-src` ships LAN dev allowances (`http://localhost:*`, `http://192.168.*:*`) in the prod CSP (`:12`). No nonces/hashes used. Fix direction: nonce-based CSP + drop eval/LAN allowances in prod builds; tighten img/media hosts to Cloudinary/Google.

### SEC-44 — Kiwify checkout URL gate is lax · **Informational**

`src/lib/kiwify-checkout.ts:10` accepts `url.protocol.startsWith("http")` (permits `http:` and any `http*:` scheme); result is a `window.location.assign` target (`src/app/premium/checkout/page.tsx:122`). Value is operator env config, not user input — hardening note only; require `https:` + host allowlist.

### SEC-45 — Stored `google_event_id` interpolated raw into URL path · **Informational**

`src/lib/calendar-sync.ts:348,382` interpolates stored event IDs raw (calendarId/token are `encodeURIComponent`-ed, `:179,332,382`). IDs originate from Google responses/DB and the host is fixed; path-segment injection would only affect the caller's own calendar calls. Encode anyway.

### SEC-46 — OAuth callback reflects `error` param into redirect query · **Informational**

`src/app/api/calendar/google/callback/route.ts:16-18` puts the raw `error` value into a same-origin redirect query. The consumer only uses it as a `Record` key lookup against static messages (`google-calendar-card.tsx:36-37`); fixed same-origin path — no XSS, no open redirect. Noted for completeness; URL-encode regardless.

---

## 4. Dependency vulnerabilities

`npm audit --json` (2026-12-09) against the full tree: **1474 packages** (851 prod / 359 dev), **84 vulnerable packages — 7 critical, 36 high, 35 moderate, 6 low** (`npm audit` exit 1). Severity below is npm's per-package maximum. The raw JSON was parsed programmatically; advisories are GHSA IDs from the audit output.

> 🚨 **Critical dependency finding — `next@16.3.2` (direct):** 19 advisories incl. **multiple unauthenticated RCE** (`GHSA-p293-qw3h-jr36`, `GHSA-2xp9-vwfh-vxw4`, `GHSA-vcvr-r3jv-pc5j`, `GHSA-2464-fhr4-w9xw`, `GHSA-673q-mjm6-r5xr`), SSRF in Image Optimization (`GHSA-cjq9-62q9-8jv4`), and Server-Action DoS (`GHSA-p3m5-59mp-jv5r`). Audit-reported fix: **upgrade to `next@16.5.1`** (non-major per audit metadata). Treat as incident-response alongside SEC-01/02 rotation — do not wait for §6 item 13. Re-run `npm audit` after upgrading; several ranges extend to ≤16.4.4, so verify the installed version actually clears them.

**Root-cause clusters (most of the 84 collapse by removing dev tools from runtime deps):**

| Cluster | Packages | Disposition |
|---|---|---|
| `cline` AI-agent CLI (+ `@cline/*`, `@opentelemetry/*`, `ai`, `simple-git` **critical** `GHSA-v5rq-49vh-5v5c`/`GHSA-x6jw-m9v5-85vh`) | ~30 | Not app runtime code — remove from `dependencies` (dev-only or delete). Single biggest win. |
| `vercel` CLI (+ `@vercel/*`, `tar` **critical**s, `undici`, `js-yaml`, `minimatch`, `path-to-regexp`, `zod`, `ajv`, `smol-toml`) | ~30 | CLI in prod deps — move to devDependencies or remove; upgrade. |
| `firebase` → `@firebase/firestore` → `@grpc/grpc-js` **high** `GHSA-m9gg-hp2v-232j` (auth-context cert confusion, `<1.13.6`) | 3 | Update `@grpc/grpc-js` transitively (audit's suggested `firebase@9.14.0` looks like a downgrade artifact — do **not** downgrade; bump the gRPC dep / newer firebase). Note: app uses Firebase **Auth only** (§7.3) — Firestore code paths may be entirely unused; verify with bundle analysis before prioritizing. |
| `typescript-eslint` chain (dev tooling) via `minimatch` | 5 | `npm audit fix` available; dev-only impact. |
| Misc transitives with fixes (`body-parser`, `follow-redirects`, `ws`, `glob`, `hono`, `node-forge`, `websocket-driver` **critical**, `cross-spawn` **critical** via `@opencode-ai/sdk`, …) | ~15 | `npm audit fix` clears most; re-audit after cluster removals (several ride in on `cline`/`vercel`). |

> Note on `next` fix version: audit metadata reported `next@16.5.1` with `isSemVerMajor: false`. Always re-run `npm audit` post-upgrade and confirm zero criticals remain; if ranges persist, move to the latest 16.x patch.

| Package | Severity | Direct | Fix (per audit) | Advisories / via |
|---|---|---|---|---|
| `@ai-sdk/gateway` | low | No | cline@3.0.3 (major) | via @ai-sdk/provider-utils |
| `@ai-sdk/otel` | low | No | cline@3.0.3 (major) | via ai |
| `@ai-sdk/provider-utils` | moderate | No | cline@3.0.3 (major) | 1 advisories: GHSA-866g-f22w-33x8 [low] via undici |
| `@cline/agents` | high | No | cline@3.0.3 (major) | via @cline/llms |
| `@cline/core` | high | No | cline@3.0.3 (major) | via @cline/agents, @cline/llms, @opentelemetry/exporter-logs-otlp-http, @opentelemetry/exporter-metrics-otlp-http, @opentelemetry/exporter-trace-otlp-http… |
| `@cline/llms` | high | No | cline@3.0.3 (major) | via @langfuse/vercel-ai-sdk, dify-ai-provider |
| `@cline/sdk` | high | No | cline@3.0.3 (major) | via @cline/core |
| `@fastify/busboy` | high | No | vercel@68.9.0 (major) | 2 advisories: GHSA-x8mw-p69m-v3mx [high], GHSA-gxm5-99cw-xjw9 [moderate] Top: @fastify/busboy vulnerable to Denial of Service via prototype-named multipart part header |
| `@firebase/firestore` | high | No | firebase@9.14.0 (major) | via @grpc/grpc-js |
| `@firebase/firestore-compat` | high | No | firebase@9.14.0 (major) | via @firebase/firestore |
| `@grpc/grpc-js` | high | No | firebase@9.14.0 (major) | 2 advisories: GHSA-m9gg-hp2v-232j [high], GHSA-f596-whhp-79r4 [low] Top: @grpc/grpc-js: In certain configurations, getAuthContext can return unauthorized certifica |
| `@hono/node-server` | moderate | No | Yes (`npm audit fix`) | 2 advisories: GHSA-jpvv-r467-5p4w [moderate], GHSA-qv5m-9pm6-hqp3 [moderate] |
| `@langfuse/vercel-ai-sdk` | low | No | cline@3.0.3 (major) | via @ai-sdk/otel |
| `@opencode-ai/sdk` | critical | No | Yes (`npm audit fix`) | via cross-spawn |
| `@opentelemetry/core` | moderate | No | cline@3.0.3 (major) | 1 advisories: GHSA-8988-4f7v-96qf [moderate] |
| `@opentelemetry/exporter-logs-otlp-http` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/otlp-exporter-base, @opentelemetry/otlp-transformer, @opentelemetry/sdk-logs |
| `@opentelemetry/exporter-metrics-otlp-http` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/otlp-exporter-base, @opentelemetry/otlp-transformer, @opentelemetry/resources, @opentelemetry/sdk-metrics |
| `@opentelemetry/exporter-trace-otlp-http` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/otlp-exporter-base, @opentelemetry/otlp-transformer, @opentelemetry/resources, @opentelemetry/sdk-trace-base |
| `@opentelemetry/otlp-exporter-base` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/otlp-transformer |
| `@opentelemetry/otlp-transformer` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/resources, @opentelemetry/sdk-logs, @opentelemetry/sdk-metrics, @opentelemetry/sdk-trace-base |
| `@opentelemetry/resources` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core |
| `@opentelemetry/sdk-logs` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/resources |
| `@opentelemetry/sdk-metrics` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/resources |
| `@opentelemetry/sdk-trace-base` | moderate | No | cline@3.0.3 (major) | via @opentelemetry/core, @opentelemetry/resources |
| `@simple-git/argv-parser` | critical | No | cline@3.0.3 (major) | 1 advisories: GHSA-v5rq-49vh-5v5c [critical] Top: simple-git: `VISUAL` editor environment variable is omitted from unsafe editor detection |
| `@tootallnate/once` | low | No | vercel@68.9.0 (major) | 1 advisories: GHSA-vpq2-c234-7xj6 [low] |
| `@typescript-eslint/eslint-plugin` | moderate | No | Yes (`npm audit fix`) | via @typescript-eslint/type-utils, @typescript-eslint/utils |
| `@typescript-eslint/parser` | moderate | No | Yes (`npm audit fix`) | via @typescript-eslint/typescript-estree |
| `@typescript-eslint/type-utils` | moderate | No | Yes (`npm audit fix`) | via @typescript-eslint/typescript-estree, @typescript-eslint/utils |
| `@typescript-eslint/typescript-estree` | moderate | No | Yes (`npm audit fix`) | via minimatch |
| `@typescript-eslint/utils` | moderate | No | Yes (`npm audit fix`) | via @typescript-eslint/typescript-estree |
| `@vercel/backends` | high | No | vercel@68.9.0 (major) | via @vercel/static-config, path-to-regexp, zod |
| `@vercel/blob` | high | No | vercel@68.9.0 (major) | via @vercel/oidc |
| `@vercel/cervel` | high | No | vercel@68.9.0 (major) | via @vercel/backends |
| `@vercel/cli-auth` | high | No | vercel@68.9.0 (major) | via @vercel/cli-config, zod |
| `@vercel/cli-config` | high | No | vercel@68.9.0 (major) | via zod |
| `@vercel/container` | moderate | No | vercel@68.9.0 (major) | via smol-toml, tar |
| `@vercel/elysia` | moderate | No | vercel@68.9.0 (major) | via @vercel/node, @vercel/static-config |
| `@vercel/express` | high | No | vercel@68.9.0 (major) | via @vercel/cervel, @vercel/node, @vercel/static-config, path-to-regexp, zod |
| `@vercel/fastify` | moderate | No | vercel@68.9.0 (major) | via @vercel/node, @vercel/static-config |
| `@vercel/fun` | high | No | vercel@68.9.0 (major) | via @tootallnate/once, path-to-regexp, tar |
| `@vercel/h3` | moderate | No | vercel@68.9.0 (major) | via @vercel/node, @vercel/static-config |
| `@vercel/hono` | high | No | vercel@68.9.0 (major) | via @vercel/node, @vercel/static-config, path-to-regexp, zod |
| `@vercel/hydrogen` | moderate | No | vercel@68.9.0 (major) | via @vercel/static-config |
| `@vercel/koa` | moderate | No | vercel@68.9.0 (major) | via @vercel/node, @vercel/static-config |
| `@vercel/nestjs` | moderate | No | vercel@68.9.0 (major) | via @vercel/node, @vercel/static-config |
| `@vercel/node` | high | No | vercel@68.9.0 (major) | via @vercel/static-config, path-to-regexp, undici |
| `@vercel/oidc` | high | No | vercel@68.9.0 (major) | via @vercel/cli-config |
| `@vercel/python` | high | No | vercel@68.9.0 (major) | via @vercel/python-analysis |
| `@vercel/python-analysis` | high | No | vercel@68.9.0 (major) | via js-yaml, minimatch, smol-toml, zod |
| `@vercel/redwood` | moderate | No | vercel@68.9.0 (major) | via @vercel/static-config |
| `@vercel/remix-builder` | high | No | vercel@68.9.0 (major) | via @vercel/static-config, path-to-regexp |
| `@vercel/rust` | moderate | No | vercel@68.9.0 (major) | via smol-toml |
| `@vercel/static-build` | moderate | No | vercel@68.9.0 (major) | via @vercel/static-config |
| `@vercel/static-config` | moderate | No | vercel@68.9.0 (major) | via ajv |
| `ai` | low | No | cline@3.0.3 (major) | via @ai-sdk/gateway, @ai-sdk/provider-utils |
| `ajv` | moderate | No | vercel@68.9.0 (major) | 1 advisories: GHSA-2g4f-4pwh-qvx6 [moderate] |
| `body-parser` | high | No | Yes (`npm audit fix`) | 1 advisories: GHSA-27r3-jxmh-p828 [high] Top: body-parser vulnerable to Denial of Service via trailing bytes after a compressed request  |
| `cline` | high | Yes | cline@3.0.3 (major) | via @cline/agents, @cline/core, @cline/llms, @cline/sdk |
| `cross-spawn` | critical | No | Yes (`npm audit fix`) | 3 advisories: GHSA-ghv9-86vm-4v8m [critical], GHSA-m6qr-m48x-3xhh [high], GHSA-w3gc-668g-rf8f [high] Top: cross-spawn: Command injection on Windows when spawning batch files; cross-spawn: Argument injection on Windows via backslashes before a double quote; cross-spawn: Command injection on Windows when the command is not a plain program name or  |
| `dify-ai-provider` | high | No | cline@3.0.3 (major) | via zod |
| `esbuild` | low | No | Yes (`npm audit fix`) | 1 advisories: GHSA-g7r4-m6w7-qqqr [low] |
| `fast-uri` | moderate | No | Yes (`npm audit fix`) | 4 advisories: GHSA-w74x-v6f9-j3xg [moderate], GHSA-xhq7-xmqj-769h [low], GHSA-wjr9-j795-jxcr [moderate], GHSA-333x-w4r6-6crp [low] |
| `firebase` | high | Yes | firebase@9.14.0 (major) | via @firebase/firestore, @firebase/firestore-compat |
| `follow-redirects` | high | No | Yes (`npm audit fix`) | 1 advisories: GHSA-mrwp-f3q8-3g9p [high] Top: follow-redirects: Cross-realm sensitiveHeaders arrays are discarded and custom credentials |
| `glob` | moderate | No | Yes (`npm audit fix`) | 3 advisories: GHSA-3g3m-2fjr-6pw4 [moderate], GHSA-qxr8-q827-836c [moderate], GHSA-c6wh-w8c3-cv3g [moderate] via minimatch |
| `hono` | moderate | No | Yes (`npm audit fix`) | 5 advisories: GHSA-4m76-xfj5-7975 [moderate], GHSA-h7mg-cq63-vhpq [moderate], GHSA-46wx-v44x-9hh2 [moderate], GHSA-4h7h-rv7c-7m2v [moderate], GHSA-3gg2-335m-rxc6 [low] |
| `ip-address` | moderate | No | Yes (`npm audit fix`) | 1 advisories: GHSA-rxp7-6hxx-x8q5 [moderate] |
| `js-yaml` | high | No | vercel@68.9.0 (major) | 4 advisories: GHSA-h67p-54hq-rp68 [moderate], GHSA-52cp-r559-cp3m [high], GHSA-5p4m-2wfm-xmqj [high], GHSA-2883-xcg3-v3hh [high] Top: js-yaml: YAML merge-key chains can force quadratic CPU consumption; JS-YAML: Quadratic CPU consumption in !!omap resolution (3.x and 4.x) — CVE-2026-59870 fix; js-yaml: maxTotalMergeKeys does not limit CPU use for empty merge sources |
| `minimatch` | high | No | vercel@68.9.0 (major) | 5 advisories: GHSA-3ppc-4f35-3m26 [high], GHSA-7r86-cg39-jmmj [high], GHSA-23c5-xmqv-rm74 [high], GHSA-g3hv-75wg-m249 [moderate], GHSA-c859-jr93-m5j4 [moderate] Top: minimatch has a ReDoS via repeated wildcards with non-matching literal in pattern; minimatch has ReDoS: matchOne() combinatorial backtracking via multiple non-adjacent GLOBS; minimatch ReDoS: nested *() extglobs generate catastrophically backtracking regular expres |
| `next` | critical | Yes | next@16.5.1 (semver) | 19 advisories: GHSA-p293-qw3h-jr36 [critical], GHSA-2xp9-vwfh-vxw4 [critical], GHSA-vcvr-r3jv-pc5j [critical], GHSA-3w37-wq28-93x7 [moderate], GHSA-4jqv-mc3x-m676 [moderate], GHSA-39w2-rjm5-chcv [low]… Top: Next.js: Unauthenticated Remote Code Execution on windows-hosted servers; Next.js: Unauthenticated Remote Code Execution in Image Optimization API when AVIF files a; Next.js: Remote Code Execution in next/og ImageResponse |
| `node-forge` | high | No | Yes (`npm audit fix`) | 22 advisories: GHSA-4642-5mcj-2rqw [low], GHSA-6wvx-3r32-xmcg [moderate], GHSA-525v-9gp9-w22h [moderate], GHSA-7wch-p9px-956x [high], GHSA-h6cr-wjv9-3cpp [low], GHSA-4487-j8r4-4g2f [low]… Top: Forge: Regular expression denial of service in PEM decoding (pem.decode); Forge: PKCS#12 MAC forgery and constant-key PBE via zero iteration count; Forge: Denial of service in TLS record processing via a record interleaved with a fragment |
| `path-to-regexp` | high | No | vercel@68.9.0 (major) | 3 advisories: GHSA-9wv6-86v2-598j [high], GHSA-j3q9-mxjg-w52f [high], GHSA-27v5-c462-wpq7 [moderate] Top: path-to-regexp outputs backtracking regular expressions; path-to-regexp vulnerable to Denial of Service via sequential optional groups |
| `qs` | moderate | No | Yes (`npm audit fix`) | 1 advisories: GHSA-6pq8-jhm2-2vcw [moderate] |
| `re2js` | high | No | Yes (`npm audit fix`) | 1 advisories: GHSA-gg6h-894w-4m9c [high] Top: RE2JS: Quadratic-time denial of service in re2js lookbehind matching |
| `simple-git` | critical | No | cline@3.0.3 (major) | 3 advisories: GHSA-x6jw-m9v5-85vh [critical], GHSA-g4wm-2vf7-vfgr [high], GHSA-858h-whjf-mvg5 [high] Top: simple-git unsafe-operation guard does not block trailer command configuration; simple-git allows command execution through unblocked Git configuration includes; simple-git: unsafe-operations plugin bypass via git long-option abbreviation (--receive-p/ via @simple-git/argv-parser |
| `smol-toml` | high | No | vercel@68.9.0 (major) | 3 advisories: GHSA-v3rj-xjv7-4jmq [moderate], GHSA-7w5x-hrqm-74c2 [high], GHSA-r4xh-jqrq-34v2 [moderate] Top: smol-toml: Denial of Service via malformed TOML documents |
| `tar` | critical | No | vercel@68.9.0 (major) | 28 advisories: GHSA-83g3-92jg-28cx [high], GHSA-qffp-2rhf-9h96 [high], GHSA-9ppj-qmqm-q256 [high], GHSA-vmf3-w455-68vh [moderate], GHSA-w8wr-v893-vjvp [moderate], GHSA-23hp-3jrh-7fpw [critical]… Top: Arbitrary File Read/Write via Hardlink Target Escape Through Symlink Chain in node-tar Ext; tar has Hardlink Path Traversal via Drive-Relative Linkpath; node-tar Symlink Path Traversal via Drive-Relative Linkpath |
| `typescript-eslint` | moderate | No | Yes (`npm audit fix`) | via @typescript-eslint/eslint-plugin, @typescript-eslint/parser, @typescript-eslint/typescript-estree, @typescript-eslint/utils |
| `undici` | high | No | vercel@68.9.0 (major) | 28 advisories: GHSA-c76h-2ccp-4975 [moderate], GHSA-g9mf-h72j-4rw9 [moderate], GHSA-cxrh-j4jr-qwg3 [low], GHSA-2mjp-6q6p-2qxm [moderate], GHSA-vrm6-8vpv-qv8q [high], GHSA-v9p9-hfj2-hcw8 [high]… Top: Undici has Unbounded Memory Consumption in WebSocket permessage-deflate Decompression; Undici has Unhandled Exception in WebSocket Client Due to Invalid server_max_window_bits V; undici vulnerable to Denial of Service via unhandled error on excessive content-encodings via @fastify/busboy |
| `vercel` | high | Yes | vercel@68.9.0 (major) | via @vercel/backends, @vercel/blob, @vercel/cli-auth, @vercel/cli-config, @vercel/container… |
| `websocket-driver` | critical | No | Yes (`npm audit fix`) | 8 advisories: GHSA-c4gv-fww2-jp3r [high], GHSA-v36f-rjg3-3v46 [critical], GHSA-9g4r-f5gq-qjrr [high], GHSA-7487-9gcw-9w8w [high], GHSA-v674-7268-hvqh [high], GHSA-j7r2-xppq-m353 [high]… Top: websocket-driver: Denial of service triggered by malformed Sec-WebSocket-Key1 header; websocket-driver: Message corruption and denial of service triggered by crafted client mes; websocket-driver: Denial of service triggered by client sending a single pong frame |
| `ws` | high | No | Yes (`npm audit fix`) | 1 advisories: GHSA-37g9-w4hg-h9qr [high] Top: ws: Memory exhaustion DoS via unbounded automatic pong responses |
| `zod` | high | No | vercel@68.9.0 (major) | 1 advisories: GHSA-mrhx-c7xc-m3w5 [high] Top: Zod can exhaust memory while validating oversized constrained collections |

> Methodology note: `npm audit --json` was run against the full tree (`package.json` + lockfile). Framework pins at audit time: `next 16.3.2`, `react/react-dom 19.2.8`, `firebase 12.18.0`, `pg 8.23.0`, `@supabase/supabase-js 2.117.2` (declared but never imported in `src/` — dead dependency, see §7), `vercel 59.11.7` (CLI) and `cline`/`cursor-cli` agent CLIs present in production `dependencies` — these last items should be dev-only; audit the table for transitive exposure and prune unused runtime deps regardless of CVE status.

## 5. What's missing entirely

Things the app has **no protection for at all** (not merely misconfigured):

1. **Bot/CAPTCHA defense** on signup, login, and password reset — nothing in `src/`; credential-stuffing and signup spam rest solely on Firebase defaults (SEC-09, SEC-17).
2. **Distributed rate limiting** — the only limiter is per-instance in-memory; on serverless it shards/resets (SEC-09). No IP-based limiting exists anywhere.
3. **MFA/2FA** — no Firebase MFA usage in web or mobile code, including for `admin`/`owner` accounts. A single phished owner password = full platform. (Enabling Firebase MFA + requiring it for privileged roles is the highest-value missing control.)
4. **Email-verification flow** — verification is never sent and enforcement is off (SEC-08). There is no "confirm your email" UX at all.
5. **Security-event monitoring/alerting** — admin *actions* are audit-logged in DB (`src/lib/db/admin.ts` `assertCanActOn` trail — good), but there is no logging/alerting for failed logins, enumeration probes, mass-IDOR scanning, webhook failures, or anomalous economy events. No one would notice SEC-05-style scanning today.
6. **Secrets scanning in CI/pre-commit** — nothing prevented SEC-01/02; no gitleaks/truffleHog, no `npm audit` CI gate observed in repo config.
7. **History/backup hygiene process** — unencrypted DB dumps were committed and a `*.sql`-ignoring `.gitignore` coexists with 59 tracked SQL files (SEC-02, SEC-41); no documented rotation/purge runbook.
8. **Session/device management** — no UI or API to list/revoke sessions; token revocation relies on Firebase defaults + the 5-min cache window (SEC-14).
9. **Nonce-based CSP** — `unsafe-inline`/`unsafe-eval` mean CSP provides little XSS backstop value (SEC-43).
10. **Password breach screening** — no `HaveIBeenPwned`-style check in code (may exist in Firebase Console — unverifiable from repo; confirm).
11. **Data-retention limits** for third-party content caches (raw calendar JSON, SEC-37) and for abandoned accounts' data.
12. **Dead-dependency hygiene** — `@supabase/*`, `vercel`, `cline`, `cursor-cli` sit in runtime `dependencies` unused by app code; every unused package is pure CVE surface (§4).
13. **WAF/bot rules verification** — Vercel-level protections (if any) are not expressed in repo config; confirm Deployment Protection / firewall rules in the Vercel dashboard.

## 6. Fix priority order

Work top-down. Items 1–3 are incident-response, not backlog.

1. **Rotate immediately:** Neon DB password + Cloudinary API secret (SEC-01). Audit Neon/Cloudinary access logs for misuse. Treat SEC-02 dump data as disclosed; assess notification duties.
2. **Purge history:** `git filter-repo`/BFG across all branches; force-push; delete `backup-before-secret-cleanup`; strip literals from `scripts/setup-vercel-env.sh` + `DEBUGGING_GUIDE.md`; add gitleaks to CI/pre-commit (SEC-01, SEC-02).
3. **Retire stale domain** `energyos.vercel.app`; confirm canonical prod domain serves HEAD build + headers (SEC-32).
4. **Signed Cloudinary uploads** server-side; retire public unsigned preset (or hard-restrict it) (SEC-03).
5. **Kill client-trusted economy paths:** delete/gate `daily-quests/progress` `sessionData` path; fix habit/task replay increments (SEC-04, SEC-11, SEC-12).
6. **Close group IDORs + enforce bans:** membership checks in achievements/milestones/weekly-quest getters; `is_banned` in `assertMember`/role resolution; pin authorization (SEC-05, SEC-06, SEC-25).
7. **Fix friend-only profile:** genuinely minimal non-friend payload; stop exposing `role` (SEC-07, SEC-27).
8. **Email verification:** send at signup, enforce in prod, rebind admin scripts to profile IDs (SEC-08, SEC-30).
9. **URL allowlists** for photo/banner/chat-media/avatar (copy kanban pattern); validate push endpoints + scope conflict updates (SEC-10, SEC-22).
10. **Real rate limiting:** Redis/Upstash or Vercel WAF, profile+IP keying, wire every write route; add CAPTCHA to auth forms (SEC-09, SEC-35).
11. **Calendar hardening:** Premium checks in connect/callback + cache gating; dedicated OAuth state secret + nonce cookie + fail-closed callback; 64-hex key enforcement + AAD + rotation plan; refresh-then-revoke disconnect (SEC-13, SEC-18, SEC-19, SEC-20).
12. **Auth hardening sweep:** token-cache keying/TTL (SEC-14); session-cookie flags or honest UX-hint labeling (SEC-15); dev-bypass tightening + example-env fix (SEC-16); server-side password policy (SEC-17); premium-link fail-closed (SEC-29).
13. **Remaining Lows/Infos + dependencies:** env-info admin-gate (SEC-21), league reset admin/cron (SEC-23), room-complete host check (SEC-24), FK reference checks (SEC-26), passthrough-field validation sweep (SEC-28), sleep_time change limits (SEC-31), timing-safe cron compares (SEC-34), query-param validation (SEC-38), repo hygiene for `.tmp-*`/SQL/docker password (SEC-41), garden caps (SEC-40), CSP tightening (SEC-43), dependency pruning (§4/§5.12). **Exception — do not wait:** the `next` 16.3.2 → 16.5.1+ upgrade (unauthenticated RCE advisories) and removing `cline`/`vercel` from runtime deps belong with items 1–2, not here (§4).

---

## 7. Appendix — checked and NOT vulnerable (explicit negatives)

Per instructions, every category was checked; areas with **no vulnerability found** are stated here with evidence rather than omitted.

### 7.1 Authentication & session management (task §1)
- **Password hashing: no custom implementation to attack.** Passwords are handled only by Firebase Auth (web `src/app/(auth)/login/page.tsx:108`, `cadastro/page.tsx:59`; mobile `apps/mobile/src/auth/context.tsx:105,108`) or posted once to Identity Toolkit for admin-create (`src/lib/db/admin.ts:524-549`). No password is ever stored in Postgres (no hash column in `PROFILE_COLUMNS`, `src/lib/db/profiles.ts:30`); `handleRoute` logs only route/method/profileId (`src/lib/http.ts:123-139`). Algorithm/cost are Firebase-internal — not auditable from this repo.
- **JWT `alg=none` / alg-confusion: none found.** No `jsonwebtoken`, `jose`, `jwtVerify`, `verifyIdToken`, `firebase-admin`, or unverified decode in `src/`/`apps/` (grep: zero hits); `package.json:42-70` carries only the client `firebase` SDK.
- **Server-side token verification is fail-closed and delegated to Google:** `src/lib/server-auth.ts:64-85` posts the bearer token to Identity Toolkit `accounts:lookup`; HTTP failure ⇒ 401 (`:74`), missing user ⇒ 401 (`:85`). Token accepted **only** via `Authorization: Bearer` (`:40-46`) — never cookie/query. Signature/issuer/audience/expiry validation is Google's; there is no local clock-skew logic to get wrong. (Cache caveat: SEC-14.)
- **Password reset:** Firebase-managed (`verifyPasswordResetCode`/`confirmPasswordReset`, `src/app/(auth)/auth/action/page.tsx:77,134`); attacker-supplied `continueUrl`/`apiKey` params explicitly ignored (`:58-60`); email shown masked (`:184`); web reset request is anti-enumeration (§7.30 contrast). No custom reset tokens exist.
- **Brute-force on password login** relies on Firebase throttling (`auth/too-many-requests` handled `login/page.tsx:35-37`, mobile `context.tsx:60-61`); there is no first-party login endpoint to additionally limit. Web login error is generic (`login/page.tsx:110-112`).
- **Google OAuth tokens never reach the client:** status/events expose only email/enabled/timestamps (`status/route.ts:14-24`, `events/route.ts:71-82`); connect returns only the consent URL; callback only redirects to a fixed same-origin path (no open redirect). Scopes are minimal (`openid email calendar.events calendar.calendarlist`, `calendar-sync.ts:28-34`). AES-GCM primitive itself is correct (SEC-19 covers key management only). **Checked: refresh tokens are encrypted at rest and never sent to the client — OK**, subject to SEC-19's key-strength caveat.
- **Kiwify webhook auth fails closed:** missing secret ⇒ 503 (`kiwify/webhook/route.ts:20-28`); HMAC-SHA1 (provider-specified) with `timingSafeEqual`, verified before JSON parse, body capped 1 MB (`route.ts:30-49`; `kiwify-webhook.ts:42-51`).

### 7.2 Authorization / access control (task §2)
- **Coverage:** scripted per-handler scan of all 154 route files (223 handlers): **219 call `requireAuth`/`requireAdmin`/`requireOwner`** (`src/lib/server-auth.ts:188-241`, which re-checks ban/delete + DB role on every request, `:156-168,210`). The 4 exceptions have sound alternative auth: Kiwify webhook (HMAC, above), Google callback (signed state — SEC-18 caveats), scheduler POST (Bearer secret, fail-closed), focus-room cleanup (admin **or** `CRON_SECRET`). No route trusts a client-supplied `userId`/`profileId` as caller identity (grep: no `searchParams.get("userId"|"profileId")`, no body-`userId` destructuring; identity derives from the verified token, `server-auth.ts:203-205`).
- **Caveat (architectural):** enforcement is per-route opt-in — `handleRoute` (`src/lib/http.ts:79-87`) does not force `requireAuth`, and `src/proxy.ts` deliberately does not authenticate APIs (`proxy.ts:37-40,72-73`). Today every route remembers; a future route could forget. Consider a lint rule/test asserting each handler calls an auth helper.
- **Admin routes are server-side, not UI-hidden:** all 12 files under `/api/admin/**` plus `env-status` call `requireAdmin`/`requireOwner` in every handler; role changes/audit/delete-requests are owner-only. DB layer adds `assertCanActOn` (owner untouchable, no admin-on-admin), self-action guards, and audited blocks (`src/lib/db/admin.ts:31-62,383-492`).
- **Verified owner/member-scoped** (changing `[id]` does not work): tasks, goals, habits (via goal), goal-logs, planner (plans/series/occurrences), daily-tasks, kanban, focus sessions + rooms (host/participant gates), groups core (detail/messages/pins-read), DMs (friendship + participant checks), friends/social accept-decline, notifications, achievements, quests, recap-share, league results, store (equip/ownership), profile/settings/push GET+DELETE/calendar/dashboard/insights/checkins. Representative evidence in audit worknotes per file (`tasks.ts:146-178`, `goal-logs.ts:384-388`, `daily-tasks.ts:495-815`, `focus.ts:509-739`, `focus-rooms.ts:210-233`, `messages.ts:136-460`, `store.ts:97-769`). Exceptions are exactly SEC-05/06/07/23/24/25/26.
- **Dev/debug routes are production-gated:** `premium/dev` 404s in prod or without flag and self-only (`premium/dev/route.ts:11-22`); `dev/groups/[id]/simulate-consistency` requires dev env + auth + group OWNER/ADMIN (`:15-37`); `/api/test` 404s in production (`test/route.ts:10-14`). Server dev-bypass cannot trigger under `NODE_ENV=production` (SEC-16 is the staging caveat).

### 7.3 Injection & input handling (task §3)
- **SQL injection: none found.** No Prisma/raw-query surface (`$queryRaw` etc.: zero hits); only `pg` `Pool` (`src/lib/db.ts:30-57`). All user values are `$n`-parameterized throughout `src/lib/db/**`. Every dynamic SQL fragment inspected traces to constants/indices: hard-coded table allowlist (categories), literal column builders (settings/goals/kanban/habits/daily-tasks/weekly-plans/groups), placeholder lists from loop counters, static SELECT compositions, DDL from constant lists. Scripts' dynamic fragments are likewise hard-coded lists — and scripts are operator CLIs, not network-reachable.
- **NoSQL injection: not applicable.** No document DB in `src/`/`apps/`; Firebase is Auth-only; `@supabase/*` is declared (`package.json:51-52`) but never imported (dead dependency — prune per §5.12).
- **XSS: no sinks found.** Zero `dangerouslySetInnerHTML`/`innerHTML`/`eval(`/`new Function` in `src/`+`apps/mobile/src/`; no markdown pipeline (no marked/rehype/remark). User content renders as React text nodes (chat via `MentionText`/`LinkedText` with `https?://`-only linkification, `ChatThread.tsx:72-115,609-620`); profile bio is additionally HTML-escaped server-side with a 100-char cap (`profiles.ts:329-342`, SEC-10 covers URLs, not markup). Notification navigation allowlists internal paths (`notification-center.tsx:60-62`); transactional email HTML contains only a server numeric code (`premium-claim.ts:93-112`).
- **SSRF: none found.** All server fetches target fixed hosts or env constants (Google Calendar, Identity Toolkit, Resend fixed URL, Cloudinary with env cloud name **and response-URL re-validation** `kanban/task-image/route.ts:54-58`). Kanban/habit stored image URLs are pinned at write time (`kanban.ts:15-26`, `daily-tasks.ts:369-382`). `next/image` restricted to `res.cloudinary.com` + `*.googleusercontent.com` (`next.config.ts:28-32`). No fetch-by-user-URL route exists; rewrites proxy only to the fixed Firebase host (`next.config.ts:46-59`). Dormant note: SEC-22's push `endpoint` becomes SSRF-relevant only if a sender is added.
- **Mass assignment: none found.** No `...body`/`Object.assign(userInput)` into DB writes (grep over `src/app/api` + `src/lib/db`); handlers pick explicit fields and DB layers re-validate. Profile PATCH accepts only `photoUrl|displayName|bio|featuredAchievements|seenRankTier` (`profile/route.ts:22-41`) — `coins/role/email/isPremium` unreachable; `seenRankTier` clamped monotonic server-side. Settings PUT builds a fixed input type with no `coins` field. Store prices are server-side (DB/constants, aura allowlist with server price map, xp-boost caps from entitlements). Prototype pollution: no deep-merge of request JSON anywhere.
- **Over-fetching/credential leakage: none found beyond SEC-07/21.** No password hashes exist to leak; public profile payload excludes email (`profile-data.ts:27-49`); calendar `SELECT *` (incl. token columns) is never serialized — status/events project explicit fields; league/pending-subscription `SELECT *` sites are internal + mapped. Error responses generic 500s (`http.ts:140`); DB details surface only outside production.
- **Validation framework:** hand-rolled (`src/lib/db/validation.ts` — `parseTitle` ≤200, `parseMessage` ≤2000, `parseEnum`, bounded `parseNumber`, strict `parseBoolean`, strict `YYYY-MM-DD`) — mostly consistent; gaps are SEC-28/38.

### 7.4 Business-logic abuse (task §4)
- **Focus Coins/XP fully server-computed; the 0-minute bug is FIXED.** Client `focusedSeconds` ignored for computation; duration = server wall-clock from `started_at` (`focus.ts:700-706`), completion requires `actual ≥ target−3s` else 409 (`:707-709`), capped at target ≤120; XP = minutes × rate; coins floored ≥10 min, capped 50/day-rules (`daily-limits.ts:155-160`). Zero seconds ⇒ zero rewards (covered by `focus-rewards.test.ts`). Double-complete: atomic `UPDATE … WHERE ended_at IS NULL` + ledger dedupe unique index. Double-start: profile `FOR UPDATE` + 10s dedupe + partial unique index with 23505 handling (`focus.ts:358,403-447`; migration `2026-12-12`). No route passes client amounts to `creditXP`/`addCoins`.
- **Daily check-in cannot be replayed/backdated:** server-forced date, `xmax=0` insert detection in one transaction, flat constant rewards (`checkins.ts:42-105`; unique constraint migration `2026-12-02`). **Sleep check-in replay-safe** (SEC-31 is the window manipulation only). **Main habit system (daily-tasks) race-safe:** `FOR UPDATE` locks, sticky `rewards_claimed`, ledger-counted daily cap, exactly-once all-done bonus.
- **Store purchases:** server prices, guarded atomic deduction `coins >= price` with rollback-on-conflict (double-submit charges twice but never grants free — decorations `:97-108`, auras `:527-538`, shields `:695-708`, banner `:172-184`); shield cap enforced in-UPDATE; seasonal gating server-side with server clock + 72h Premium early access, dev override ignored in prod (`seasons.ts:132,229-249`).
- **XP-boost idempotency IS enforced:** route requires key (`xp-boost/route.ts:63-65`); DB validates UUID, locks row, returns stored result on replay rejecting quantity mismatch, deduction + request row share one transaction (`xp-boost.ts:56-143`; PK `(profile_id,idempotency_key)` migration `2026-10-18`).
- **Quest/achievement claims exactly-once:** `FOR UPDATE` + `is_claimed` + `ON CONFLICT DO NOTHING` rowCount gate before paying (`daily-quests.ts:623-710`, esp. `:668-677`; `achievements.ts:104-125`). Streaks derive from server `ended_at` dates under `FOR UPDATE`; shield consumption inserts marker before decrement (`store.ts:288-310`).
- **Premium is server-decided:** single predicate (granting status ∧ `access_until > now()`, `subscriptions.ts:40-107`); caps resolved from entitlements server-side; manual premium themes rejected 403 for free users (`settings/route.ts:44-49`); calendar sync engine refuses non-Premium (`calendar-sync.ts:473-512`); checkout `s1=profileId` minted from token server-side (`checkout-link/route.ts:20-40`); no client confirmation grants Premium. Kiwify webhook: fail-closed, pre-parse HMAC, strict product allowlist, `(provider,order_id,event_type)` dedup, refund/chargeback ⇒ `ended` (`kiwify-webhook.ts`; migration `2026-12-06`) — matches `kiwify-webhook.test.ts`. Premium claim-by-email requires verified email, HMAC-hashed codes, 10-min TTL, 5-attempt cap, 60s cooldown + persistent rate limits (`subscriptions.ts:481-643`; SEC-29 caveat only). Exceptions: SEC-04/11/12 (legacy paths), SEC-13 (calendar), SEC-31 (sleep window).

### 7.5 Secrets & configuration (task §5)
- **`.env` files correctly untracked/ignored:** tracked env files are only `.env.example` + `apps/mobile/.env.example` (verified `git ls-files`); `.gitignore:18-20,40-43` covers `.env*`; history name-scan shows `.env*` never committed except example. `.env.example` at HEAD is placeholders throughout.
- **No server secret leaks via `NEXT_PUBLIC_`:** complete tracked set is Firebase config (public by design), Cloudinary cloud/preset (SEC-03), dev-bypass public flags, app/GA/Kiwify URLs + prices, VAPID **public** key. `DATABASE_URL`, `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET`, `CRON_*`, `SCHEDULER_SECRET`, `KIWIFY_WEBHOOK_TOKEN` are server-only.
- **Build output scan (`.next/`, ~2,768 files):** zero hits for server-secret values or `postgres://…@` patterns in client/server output. Sole exception: the *local* dev build contains the dev-auth stub (`DEV_PROFILE_ID` value in static chunks) because it was built with `.env.local` — never deploy an artifact built from dev env. Production Vercel env values are unverifiable from repo.
- **CORS: checked OK.** Only implementation is `src/proxy.ts:12-15,46-54`: reflects `Origin` only on exact allowlist match (`src/lib/mobile-cors.ts:22-31`, prod default-deny, tested in `mobile-cors.test.ts`), fixed methods/headers, **no `Access-Control-Allow-Credentials`, no `*`** in app code. (Vercel edge adds `Access-Control-Allow-Origin: *` to static/404 responses — harmless for Bearer APIs without credentials, noted in SEC-32 checks.) Preflight from disallowed origins ⇒ 403.
- **Google refresh tokens:** encrypted at rest (AES-256-GCM), never serialized to clients (§7.1) — OK modulo SEC-19/20.

### 7.6 Dependencies & infrastructure (task §6)
- Dependency table: §4 (filled from `npm audit` run for this report).
- **Security headers on the deployed app (live, 2026-12-09):** prod `energyos-tan.vercel.app/login` ⇒ 200 with CSP (as configured, weaknesses SEC-43), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, HSTS preload. `GET /api/env-info` without auth ⇒ 401 (route enforces auth). Stale `energyos.vercel.app` ⇒ headers absent (SEC-32). `GET /api/test` on prod ⇒ 307 to `/` (proxy protected-page redirect; route itself 404s in prod code).
- **Rate limiting on public routes:** present but sparse/in-memory (SEC-09); signup/login/reset have no server routes (Firebase throttling only, no CAPTCHA).
- **Framework currency:** Next `16.3.2`, React `19.2.8` at lockfile — current-generation; `src/proxy.ts` follows the Next 16 proxy convention. CVE specifics: §4.

### 7.7 File & data handling (task §7)
- **No local-filesystem upload handling** (no multer, no path joins from filenames) — path traversal surface: none. Kanban forwards filenames only as multipart metadata to Cloudinary.
- **Kanban task-image upload is exemplary:** auth + rate-limit + extension/MIME + 5 MB cap + **magic-byte verification** (PNG/JPEG/WebP; SVG/GIF rejected) + returned-URL host pinning (`src/app/api/kanban/task-image/route.ts:9-62`, `src/lib/kanban-image-upload.ts`). Client-side type checks elsewhere (photo/banner/chat) are the weak flows in SEC-03/10.
- **SVG stored-XSS: no executable sink.** SVGs are excluded from image allowlists except via banner `startsWith("image/")` and `data:image/svg+xml` photos (SEC-10); served cross-origin from Cloudinary and rendered via `<img>` (inert), never `<object>`/inline. Risk is phishing/tracking, not script execution.
- **Profile bio: checked OK.** Write: trim, reject >100 chars, escape `<>"'` (`src/lib/db/profiles.ts:329-342`, verified). Render: zero `dangerouslySetInnerHTML` in `src/`; no web/mobile UI currently renders `bio` at all (type + mapping only; social SELECTs exclude it). Double-protected and currently dormant — keep it that way if a bio display is added.
- **Over-fetching:** see §7.3 (no hashes exist; email excluded from public payloads; token columns never serialized). Exceptions: SEC-07 (role/full payload to non-friends), SEC-21 (env-info).

---

*End of report. Re-audit after remediation should re-run: secret/history scans (SEC-01/02), live header checks on all public hostnames (SEC-32), route-coverage scan (§7.2), and economy replay tests for the legacy paths (SEC-04/11/12).*
