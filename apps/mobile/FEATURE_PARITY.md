# EnergyOS mobile parity tracker

**Audit date:** 2026-12-23
**Scope:** Baseline audit of the root web app, `apps/mobile`, `public/`,
`supabase/`, `src/db-schema.sql`, and `migrations/`, followed by implementation
progress updates. Statuses reflect the current source, not the original
read-only audit snapshot.

## Summary

- The active Expo Router app is `apps/mobile/src/app`. It has Firebase
  email/password auth, five tabs, and partial implementations of the daily loop,
  planner, personal focus, social, goals, profile/settings, rewards, and reports.
- The mobile client calls the existing Next.js HTTP API using a Firebase bearer
  token. It does not import server DB code or connect directly to PostgreSQL.
- The existing parity inventory was stale in places; the statuses below reflect
  current source/API calls, not that earlier snapshot.
- Web routes currently include 29 page routes and the server exposes 164 API
  handler files. The mobile app has 19 screen files, including its development
  UI playground.
- `apps/mobile/energyos/` is a second, nested Expo starter/template with its own
  package/config/source tree. It is not the active app entry configured by
  `apps/mobile/package.json`; avoid treating its screens as product coverage.
- `packages/energy-domain` now shares aura definitions, image-path resolution,
  garden stage mapping, and focus growth rules between web and mobile.
- The `supabase/` directory contains configuration, but the product data path
  inspected here is Next.js API → server-side PostgreSQL/Neon, not a Supabase
  client/RLS data path.

Status meanings: **done** = that scoped mobile flow is present and wired to its
API; **partial** = some of the web capability is present; **missing** = no
corresponding mobile flow/API call was found.

## Implemented feature slice: energy characters and aura selection

- Moved the shared energy/aura catalog, image candidate resolution, garden
  progression mapping, and focus growth-stage calculation into
  `packages/energy-domain`; the web imports it through compatibility re-exports.
- Copied all 98 PNGs under `public/energies` and all 42 PNGs under
  `public/assets/seasons` into the mobile app, preserving their source paths
  and resizing artwork to a maximum 512px edge (about 22 MB total).
- `apps/mobile/scripts/generate-character-assets.mjs` generates the static
  `require()` registry required by Metro. Regenerate it with
  `npm run assets:characters --workspace=apps/mobile` after changing those
  copied assets.
- Focus loads server-owned/seasonal aura IDs, restores and persists the
  selected aura through `/api/settings`, and sends the chosen `energyType` to
  the existing focus API. Timer growth stages use the shared 33% threshold and
  keep the session's aura fixed for that run.
- Garden cards render the matching stage artwork using shared server status
  and growth-stage rules. Store aura purchases call the existing
  `/api/store/auras` endpoint; the server remains authoritative for balance,
  ownership and season checks. Premium auras are shown as gated; no billing
  integration or payment behavior was added.
- The source repository has no artwork for the `ghost` and `witch_hat` auras.
  Their native cards show an accessible placeholder rather than substituting
  unrelated character art. The pumpkin has only two legacy stage images.
- Verification: focused shared-domain tests and root TypeScript check pass;
  Expo web export resolves the static asset registry. Mobile workspace
  type-check/lint currently encounter unrelated existing issues; details are
  recorded under release/validation notes below.

## Page-route parity

Web routes below are user-facing `src/app/**/page.tsx` paths. Route groups such
as `(auth)` are omitted from the public URL.

| Web route(s) | Mobile route/screen | Status | Notes |
|---|---|---|---|
| `/` | `/` (`src/app/index.tsx`) | missing | Mobile entry/auth routing exists, but no web marketing landing page. |
| `/login`, `/cadastro` | `/(auth)/sign-in`, `/(auth)/sign-up` | partial | Email/password flows exist; Google native sign-in is pending. |
| `/auth/action` | `/(auth)/forgot-password` | partial | Password reset exists; other web email-action flows are not reproduced. |
| `/auth/callback` | `energyos` scheme configured | missing | No native OAuth callback screen/flow was found. |
| `/dashboard` | `/(tabs)` | partial | Dashboard, check-in, daily tasks and habit creation/progress exist; history/editing and daily quests are incomplete. |
| `/dashboard/consistencia`, `/relatorio` | `/(tabs)/more/reports` | partial | Report metrics and streak-calendar summary exist; monthly recap and full consistency views are missing. |
| `/planner` | `/(tabs)/planner` | partial | Weekly plans load/create/complete/delete; day/month calendar and recurring-series controls are missing. |
| `/salas-de-foco` | `/(tabs)/focus` | partial | Personal focus, owned aura selection, growth artwork and room list/create/join exist; room controls and reliable active-session restoration are missing. |
| `/amigos`, `/social` | `/(tabs)/social` | partial | Search, friend requests, group list/create exist; public profile details and richer social actions are missing. |
| `/grupos` | `/(tabs)/social`, `/(tabs)/more/groups/[id]` | partial | Group text chat exists; invite/member/leaderboard management is missing. |
| `/perfil` | `/(tabs)/profile` | partial | Own profile display-name edit and streak display exist; avatar/photo customization is missing. |
| `/perfil/[id]` | — | missing | No public profile detail screen. |
| `/configuracoes` | `/(tabs)/more/settings` | partial | Persisted theme, notification-preference and routine fields exist; native push registration is not wired. |
| `/loja` | `/(tabs)/more/store` | partial | Decoration, shield and server-validated aura purchases exist; banner/design/boost inventory and Premium entitlement details are incomplete. |
| `/jardim` | `/(tabs)/more/garden` | partial | Garden entries use shared character stages and local artwork; full web visuals/interactions are not established. |
| `/liga` | `/(tabs)/more/league` | partial | Current league standings load; broader results/history/reward flows are missing. |
| `/premium`, `/premium/checkout`, `/premium/obrigado`, `/premium/resultado` | — | missing | No mobile premium status/purchase/recovery screens or Google Play billing. |
| `/sono` | — | missing | Sleep check-in/insights screens are not present. |
| `/admin`, `/admin/equipe`, `/admin/grupos`, `/admin/usuarios`, `/admin/usuarios/[id]` | — | missing | No mobile admin console. |
| `/dev/tour-preview` | — | missing | No mobile equivalent. |

Active Expo Router screen files:

| Mobile route file | Status |
|---|---|
| `src/app/index.tsx` | partial — entry/auth routing |
| `src/app/(auth)/forgot-password.tsx` | done |
| `src/app/(auth)/sign-in.tsx` | partial — Google native sign-in pending |
| `src/app/(auth)/sign-up.tsx` | done |
| `src/app/(tabs)/index.tsx` | partial — dashboard |
| `src/app/(tabs)/planner.tsx` | partial |
| `src/app/(tabs)/focus.tsx` | partial |
| `src/app/(tabs)/social.tsx` | partial |
| `src/app/(tabs)/profile.tsx` | partial |
| `src/app/(tabs)/ui-playground.tsx` | done — development-only |
| `src/app/(tabs)/more/achievements.tsx` | partial |
| `src/app/(tabs)/more/garden.tsx` | partial |
| `src/app/(tabs)/more/goals.tsx` | partial |
| `src/app/(tabs)/more/league.tsx` | partial |
| `src/app/(tabs)/more/reports.tsx` | partial |
| `src/app/(tabs)/more/settings.tsx` | partial |
| `src/app/(tabs)/more/store.tsx` | partial |
| `src/app/(tabs)/more/dm/[friendId].tsx` | partial |
| `src/app/(tabs)/more/groups/[id].tsx` | partial |

`_layout.tsx` files define the auth, tab and secondary-screen navigators; they
are not additional page screens. Secondary routes stay inside the authenticated
tab stack.

## Mobile HTTP API calls

All mobile HTTP calls found in `apps/mobile/src` use the shared authenticated
API client and the existing server API. These are endpoint paths (dynamic IDs
shown in brackets); methods listed are used by the app.

| Feature | Mobile calls | Status |
|---|---|---|
| Dashboard | `GET /api/dashboard`; `GET /api/daily-tasks`; `POST /api/checkins`; `POST /api/tasks/[id]/complete`; `POST /api/daily-tasks`; `PATCH /api/daily-tasks/[id]` | partial |
| Personal focus | `GET`, `POST /api/focus` (start/end/give-up/pause/resume/cancel actions); `GET`, `PATCH /api/settings` (restore/persist aura choice); `GET /api/store` (owned/seasonal aura IDs) | partial |
| Focus rooms | `GET`, `POST /api/focus-rooms`; `POST /api/focus-rooms/[roomId]/join` | partial |
| Planner | `GET`, `POST /api/weekly-plans`; `PATCH`, `DELETE /api/weekly-plans/[id]` | partial |
| Social/friends | `GET /api/friends`; `GET /api/friends/requests`; `GET /api/social/search`; `POST /api/friends`; `PATCH`, `DELETE /api/friends/[id]` | partial |
| Groups/chat | `GET`, `POST /api/groups`; `GET /api/groups/[id]`; `GET`, `POST /api/groups/[id]/messages`; `POST /api/groups/[id]/read` | partial |
| Direct messages | `GET`, `POST /api/dm/[friendId]`; `POST /api/dm/[friendId]/read` | partial |
| Goals | `GET`, `POST /api/goals`; `POST /api/goal-logs` | partial |
| Profile/settings | `GET`, `PATCH /api/profile`; `GET`, `PUT /api/settings` | partial |
| Achievements | `GET`, `POST`, `PATCH /api/achievements` | partial |
| Store/garden/league | `GET /api/store`; `POST /api/store/auras`; `POST`, `PATCH /api/store/decorations`; `POST /api/store/shields`; `GET /api/garden`; `GET /api/league-new` | partial |
| Reports | `GET /api/relatorio`; `GET /api/streak-calendar` | partial |

### Existing API surface not currently called by mobile

The following server route families exist but were not found in mobile calls:

| Web API family | Mobile status |
|---|---|
| `/api/admin/*`, `/api/env-info`, `/api/env-status`, `/api/dev/*` | missing (admin/diagnostic-only) |
| `/api/calendar/*` | missing (Google Calendar integration) |
| `/api/categories/*`, `/api/habits/*`, `/api/daily-tasks/history`, `/api/daily-tasks/reorder` | missing (full habit/category/history management) |
| `/api/daily-quests/*`, `/api/daily-missions/*`, `/api/sono` | missing (quests and sleep) |
| `/api/insights`, `/api/kanban/*`, `/api/tasks`, `/api/tasks/[id]` | missing (insights detail, Kanban and broader task management) |
| `/api/focus-rooms/*` other than collection/list/create and join; `/api/focus-rooms/requests/*` | missing (room lifecycle, participant controls, requests/presence) |
| `/api/friends/[id]`, `/api/dm/by-username`, `/api/dm/messages/*`, `/api/dm/[friendId]/pins` | missing (friend detail and message actions/pins) |
| `/api/groups/*` other than list/create, group detail/messages/read | missing (invites, members, settings, pins, reactions, achievements, quests and leaderboard) |
| `/api/social/[username]`, `/api/social/profile/[id]`, `/api/social/daily-focus`, `/api/social/unread` | missing |
| `/api/premium/*` | missing (status, entitlements, checkout/claims/reminders) |
| `/api/vacation/*` | missing |
| `/api/notifications/*`, `/api/push/*`, `/api/push-subscriptions` | missing for native push/notification center |
| `/api/calendar/*`, `/api/media/sign` | missing (integration and native media upload) |
| `/api/recap/*`, `/api/seasons/status` | missing |
| `/api/store/banner`, `/api/store/shield-designs`, `/api/store/xp-boost/*` | missing |
| `/api/league/*`, `/api/league-new/results` | missing (additional standings/results flows) |
| `/api/weekly-plans/series/*` | missing (recurrence controls) |
| `/api/profile/data`, `/api/premium/*`, `/api/admin/delete-requests/*` | missing from mobile; no in-app account deletion flow was found |
| `/api/kiwify/webhook`, `/api/scheduler/*` | server-to-server jobs; not mobile client calls |

The route families above are coverage gaps, not a request to expose every web
endpoint in the mobile client. Keep server authorization and server-computed
state authoritative.

## Business rules and native capabilities

| Area | Web/server source of truth | Mobile status |
|---|---|---|
| XP/coins | Server awards and records rewards through the XP ledger; a first daily check-in grants 15 XP + 5 coins, plus a streak bonus of 5 XP per current streak day capped at 50 XP. Idempotency and product-day resolution are server-side. | partial — mobile submits actions and renders returned awards; it must not calculate rewards locally. |
| Streaks | Server/profile and streak-calendar data are authoritative; product days use `America/Sao_Paulo`. Shield use and streak-day records are server-managed. | partial — current streak and report calendar display; no complete streak/shield management or vacation integration. |
| Vacation mode | Premium-only; up to 15 days, with a six-month unlock interval, account timezone handling, cooldown/budget checks and server-managed streak freeze/welcome-back state. | missing — no mobile vacation status/activate/end/welcome-back calls or UI. |
| Store | Server validates balance, ownership, entitlements, seasonal windows and purchases. Shield base cost is 200 coins; premium entitlements affect capacity. | partial — decorations, shields and aura purchases use existing APIs; banners, shield designs, XP boosts and full entitlement UX remain incomplete. |
| Premium/payments | Web checkout uses Kiwify; server subscription records/entitlements are authoritative. | missing — do not redirect Google Play-distributed users to external checkout for digital goods without confirming policy eligibility. |
| Avatar frames | Server recognizes premium frame IDs and enforces entitlement when equipping. | missing — no native frame catalogue, entitlement display, equip flow or rendering. |
| Integrations | Google Calendar OAuth/status/sync endpoints and server-held OAuth secrets exist. | missing — no mobile integration screen or OAuth flow. |
| Notifications | Web push uses service workers/VAPID; settings include persisted reminder preferences. Mobile focus uses local scheduled notifications for the timer. | partial — local focus completion notification and preference editing exist; no APNs/FCM/Expo token registration, push delivery, native notification center or reminder-event integration. |
| Authentication/deep links | Firebase ID token bearer auth; server resolves identity and enforces ownership. | partial — email/password, registration, reset, restore and sign-out exist; Google sign-in/native OAuth callback not implemented. Scheme `energyos` is configured, but end-to-end deep-link behavior is unverified. |
| Database access / RLS | Existing API owns PostgreSQL access. The inspected repository does not use a mobile Supabase client or Supabase RLS data path. | done for boundary — client calls HTTP only. Live auth/ownership checks were not exercised in this read-only audit; verify API authorization with a development account before release. |
| UI foundation | Web identity uses dark atmospheric surfaces and EnergyOS accents/assets. | partial — native tokens, shared UI primitives, safe-area provider, five tabs, some accessibility labels, haptics and Reanimated exist. Exact asset/color parity and 48dp minimum targets have not been comprehensively verified. |

## Database table inventory

Tables below were enumerated from `src/db-schema.sql` and SQL migrations, then
grouped by product area. The status describes mobile API coverage; **mobile
does not access any of these tables directly**.

| Area and tables | Status |
|---|---|
| Identity/settings: `profiles`, `user_settings`, `user_titles`, `categories` | partial — profile/settings supported; title/category features incomplete. |
| Daily routine: `daily_checkins`, `tasks`, `habits`, `habit_completions`, `user_daily_tasks`, `profile_daily_tasks`, `daily_task_pool`, `daily_task_log` | partial — check-in and current task/habit actions exist; history/editing and complete scheduling are missing. |
| Quests/sleep/insights: `daily_quests`, `user_quest_progress`, `daily_mission_claims`, `daily_sleep_checkins`, `insights` | missing or partial — report endpoint is used, but quests, sleep and detailed insights are not. |
| Goals/planning: `goals`, `goal_logs`, `weekly_plans`, `weekly_plan_series`, `weekly_plan_occurrences`, `planner_items`, `planner_completions` | partial — goals/logging and basic weekly plans exist; recurrence and calendar management do not. |
| Kanban: `kanban_tasks`, `kanban_labels` | missing. |
| Focus/rewards: `focus_sessions`, `focus_session_events`, `xp_ledger`, `user_xp`, `coin_transactions`, `active_xp_boost`, `user_potions`, `xp_boost_purchase_requests` | partial — focus actions and server rewards exist; active-session restoration and boost inventory/actions are missing. |
| Streak/vacation: `streak_day_log`, `streak_shield_usage`, `streak_shield_designs`, `user_streak_shield_designs`, `vacation_periods` | partial — calendar and shield purchase exist; designs and vacation mode are missing. |
| Focus rooms: `focus_rooms`, `room_participants`, `room_join_requests`, `group_focus_room_presence` | partial — list/create/join only; room control and presence flows are missing. |
| Friends/DM: `friendships`, `direct_messages`, `dm_reads`, `message_reactions`, `pinned_messages` | partial — friend requests and text DMs/read state; reactions, pins and richer actions are missing. |
| Groups: `groups`, `group_members`, `group_invites`, `group_messages`, `group_reads`, `group_achievements`, `group_achievement_claims`, `group_activity_milestones`, `group_milestone_claims`, `group_weekly_quests`, `group_weekly_quest_claims`, `group_focus_contributions` | partial — group list/create/text chat/read state; management and reward/social subfeatures are missing. |
| Achievements: `achievements`, `user_achievement_progress`, `achievement_rewards`, `achievement_progress_events`, `streak_achievement_tier_migrations` | partial — progress/highlights routes are used; full reward/history UX is not. |
| Store/garden: `avatar_decorations`, `user_decorations`, `garden_entries`, `user_auras` | partial — decorations, garden artwork and aura purchase/selection are supported; banner and other seasonal inventory flows remain incomplete. |
| League/recap: `league_groups`, `league_group_members`, `league_standings`, `league_entries`, `league_weekly_results`, `monthly_recaps`, `monthly_recap_history` | partial — current league and report data only; detailed results and recap are missing. |
| Premium/payments: `subscriptions`, `subscription_events`, `pending_subscriptions`, `purchase_email_links`, `premium_link_challenges`, `premium_link_requests`, `premium_reminder_slots`, `premium_reminder_events` | missing from mobile. |
| Calendar/media: `calendar_connections`, `calendar_event_map`, `external_calendar_events`, `external_events`, `media_sign_grants` | missing from mobile. |
| Notifications: `notifications`, `push_subscriptions`, `reminder_deliveries` | partial — preference fields and local focus notice only; native push and notification-center flows are missing. |
| Admin/system: `admin_audit_log`, `admin_delete_requests`, `rate_limit_buckets` | missing from mobile; server/admin-only data. |

## Environment, Play Store and release gates

- Root web `.env.example` variable names: `NEXT_PUBLIC_FIREBASE_API_KEY`,
  `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`,
  `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`,
  `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`,
  `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`, `NEXT_PUBLIC_APP_URL`, `DATABASE_URL`,
  `DATABASE_SSL_STRICT`, `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`,
  `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET`, `CLOUDINARY_API_KEY`,
  `CLOUDINARY_API_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`,
  `AUTH_ENFORCE_VERIFIED`, `AUTH_ALLOW_UNVERIFIED`, `DEV_AUTH_BYPASS`,
  `DEV_PROFILE_ID`, `CRON_SECRET`, `SCHEDULER_SECRET`, `NEXT_PUBLIC_VAPID_KEY`,
  `VAPID_PRIVATE_KEY`, `NEXT_PUBLIC_KIWIFY_MONTHLY_CHECKOUT_URL`,
  `NEXT_PUBLIC_KIWIFY_ANNUAL_CHECKOUT_URL`,
  `NEXT_PUBLIC_PREMIUM_MONTHLY_PRICE_BRL`, `NEXT_PUBLIC_PREMIUM_ANNUAL_PRICE_BRL`,
  `NEXT_PUBLIC_KIWIFY_CUSTOMER_AREA_URL`, `NEXT_PUBLIC_REFUND_POLICY_URL`,
  `KIWIFY_WEBHOOK_TOKEN`, `KIWIFY_MONTHLY_PRODUCT_ID`,
  `KIWIFY_ANNUAL_PRODUCT_ID`, `PREMIUM_LINK_CODE_SECRET`, `DEV_PREMIUM_TOOLS`,
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`,
  `GOOGLE_TOKEN_ENC_KEY`, and `GOOGLE_OAUTH_STATE_SECRET`. Values are
  intentionally not reproduced here.
- Mobile `.env.example` names: `EXPO_PUBLIC_API_BASE_URL`,
  `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`,
  `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`,
  `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `EXPO_PUBLIC_FIREBASE_APP_ID`,
  and `EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID`. The app code reads the API base
  URL and Firebase client configuration; the measurement ID is not consumed by
  the inspected mobile source. Never place database URLs, service/admin
  credentials, OAuth client secrets, payment secrets or other server secrets in
  the Expo bundle.
- `app.config.ts` already sets scheme `energyos`, but no Android package name or
  explicit target API is declared there. Confirm the resolved Android build
  targets API 36 or newer and configure a stable package name before publishing.
- No in-app account-deletion flow or privacy-policy link was found in the mobile
  routes/config. Both are release blockers for the requested Play Store scope.
- Preliminary payment plan (approval required before any payment coding): keep
  Kiwify for web purchases; for Android Play distribution, use Google Play
  Billing for digital Premium access, verify purchase/renewal state on the
  server, map verified purchases to the existing subscription entitlement, and
  provide restore/manage-subscription flows. Choose an Expo-compatible native
  integration and validate current Play policy and product eligibility before
  implementation; no client-side secret or client-authoritative entitlement.
- `node --import tsx --test src/lib/focus-growth.test.ts src/lib/aura-images.test.ts`
  passes (13 tests), and root `npx tsc --noEmit` passes.
- `expo export --platform web` and `expo export --platform android` both
  succeed and resolve the static character assets.
- Mobile `tsc --noEmit` is blocked by the existing error in
  `apps/mobile/src/components/ui/floating-tab-bar.tsx` at line 321 (a `string`
  is not assignable to the `NavIconName` union). Full Expo lint is blocked by
  the existing `react-hooks/set-state-in-effect` finding in
  `apps/mobile/src/app/(tabs)/focus.tsx` at line 508. Lint of the changed mobile
  files passes when that pre-existing rule finding is excluded.
- No live authenticated API, database/RLS, physical-device, Play Store, or
  purchase test has been run. To test locally, start the root API with
  `npm run dev`, ensure `EXPO_PUBLIC_API_BASE_URL` reaches it, then start Expo
  with `npm run start --workspace=apps/mobile -- --lan`. Use an owned aura in
  Focus, verify the art advances, and test a soft-currency aura purchase only
  with an account that has enough in-game coins.
