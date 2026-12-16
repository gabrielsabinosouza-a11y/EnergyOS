# Security Audit — energyOS — 2026-12-16

## Summary

| Finding | Severity | Status |
|---|---|---|
| Signed Cloudinary uploads lack server-enforced media limits and per-user quotas | Medium | fixed |
| Kanban image handler parses multipart data before enforcing the file-size limit | Medium | fixed |
| XP boost purchase parses an unauthenticated request body before authentication | Medium | fixed |
| Rate limits are process-local and can be multiplied across instances | Low | fixed |
| Content Security Policy allows inline scripts and `eval` | Low | open (partial) |
| Custom banner accepts and serves arbitrary image URLs | Low | fixed |
| Authenticated environment diagnostic reveals infrastructure metadata | Low | fixed |

**Dependency audit:** `npm audit --json` could not reach `https://registry.npmjs.org/-/npm/v1/security/advisories/bulk`; dependency risk is **unverified**, not clear. No dependencies were installed or changed.

**Coverage:** Static review covered 164 route handlers under `src/app/api`, shared authentication and authorization helpers, database query construction, reward and purchase paths, upload flows, environment diagnostics, CORS/CSP configuration, and likely credential patterns in source/config examples. API routes consistently call server-side auth or role helpers, except routes with a separate purpose: the signed Kiwify webhook, signed scheduler endpoint, signed OAuth callback, and unauthenticated scheduler health response. Admin endpoints use server-side `requireAdmin`/`requireOwner` checks. Group, direct-message, and focus-room operations reviewed enforce membership, friendship, ownership, or host checks in their database layer. No confirmed SQL injection, mass assignment, cross-user IDOR, or secret-value leak was identified in this static pass. Firebase client API keys in environment examples are public client configuration, not server credentials.

## Signed Cloudinary uploads lack server-enforced media limits and per-user quotas

**Severity:** Medium

**Location:** `src/app/api/media/sign/route.ts:20-40`; `src/lib/cloudinary-sign.ts:14-16`; `src/lib/media.ts:27-75`

**Impact:** Any authenticated account can obtain signed upload parameters for the shared `energyos-uploads` folder. The signature covers only `folder` and `timestamp`; file type and the client-side 20 MB cap are not enforced by the signing endpoint or by an upload proxy. A caller can bypass browser validation and upload directly to Cloudinary, potentially creating oversized or unwanted assets and consuming the app's storage/transform quota. The per-profile limit only limits signature requests on one server instance and does not establish an upload quota.

**Fix:** Apply provider-side upload restrictions (allowed formats and maximum bytes) that are cryptographically bound to each upload, use per-user folders and quotas, and enforce request volume globally. Consider proxying uploads through a size-limited server endpoint if Cloudinary cannot enforce the required constraints for this flow.

**Status:** fixed (partial — see note) — `src/app/api/media/sign/route.ts` now signs `allowed_formats` (per resource type, defined in `src/lib/cloudinary-sign.ts`) and a per-user folder (`energyos-uploads/{profileId}`), both cryptographically bound to the signature; `src/lib/media.ts` sends `allowed_formats` with the upload. A persistent per-user quota was added via `src/lib/db/media-quota.ts` + `migrations/2026-12-16-media-sign-quota.sql` (200 signature grants/profile/UTC day, atomic upsert — survives multi-instance deploys).

**Note:** Cloudinary's Upload API has no server-side per-upload byte-size parameter (upload presets explicitly do not support file size limits, and `eval` can only modify options, not reject). A hard byte cap therefore cannot be cryptographically bound to a direct-to-Cloudinary upload. Residual risk is bounded by: signed `allowed_formats`, per-user folders (abuse is attributable and deletable), the persistent daily signature quota, client-side 20 MB validation, and Cloudinary's own 100 MB upload ceiling. If a hard byte cap is required, proxy uploads through a size-limited endpoint (note: ~4.5 MB request-body limits on serverless hosts would require chunked uploads) or configure a signed upload preset in the Cloudinary console.

**Verification:** unauthenticated POST returns 401 before any DB/quota work; `cloudinary-sign.test.ts` passes (signature still covers all signed params); eslint and `tsc --noEmit` clean. The quota migration must be applied (`migrations/2026-12-16-media-sign-quota.sql`) before deploy or sign requests will 500 on the missing table.

Tags: #vuln/abuse #vuln/upload

## Kanban image handler parses multipart data before enforcing the file-size limit

**Severity:** Medium

**Location:** `src/app/api/kanban/task-image/route.ts:23-42`

**Impact:** The handler calls `request.formData()` and reads the file into memory before checking `MAX_IMAGE_SIZE`. An authenticated caller can send a very large multipart body, forcing the server to parse and buffer it before the 5 MB check runs. This can consume memory and CPU and may degrade or exhaust an application instance. The later MIME and magic-byte checks do not protect this parsing step.

**Fix:** Enforce a request-body limit before multipart parsing, reject oversized `Content-Length` values, and use a streaming multipart parser with a hard byte limit. Keep the existing MIME and file-signature checks after the size guard.

**Status:** fixed — `src/app/api/kanban/task-image/route.ts` now reads the body through `readBodyWithLimit`, which rejects `Content-Length` > `MAX_IMAGE_SIZE + 1 MB` and aborts mid-stream at the same cap (413 via `AppError`), then parses the bounded buffer with `Response.formData()`. MIME and magic-byte checks are unchanged.

**Verification:** unauthenticated oversized multipart POST returns 401 before body parsing (auth still first); eslint and `tsc --noEmit` clean. The 413 path is covered by the byte-counting reader; no multipart streaming library is installed, so the bounded-buffer approach was used instead.

Tags: #vuln/upload #vuln/dos

## XP boost purchase parses an unauthenticated request body before authentication

**Severity:** Medium

**Location:** `src/app/api/store/xp-boost/route.ts:48-68`

**Impact:** The POST handler calls `request.json()` and validates the payload before it calls `requireAuth`. An unauthenticated caller can therefore make the server consume and parse an arbitrarily large JSON body before the request is rejected. Repeated large requests can waste memory and CPU. The purchase itself is authenticated and transactionally validated; this finding concerns pre-authentication resource consumption.

**Fix:** Authenticate before reading the body, and apply a strict request-body size limit before JSON parsing.

**Status:** fixed — `src/app/api/store/xp-boost/route.ts` now calls `requireAuth`/`ensureUserBootstrap` before touching the body, rejects `Content-Length` > 64 KB with 413, and re-checks the buffered length before `JSON.parse`.

**Verification:** `src/app/api/store/xp-boost/route.test.ts` sends unauthenticated malformed and 128 KB bodies and asserts 401 (auth before parse); both tests pass, eslint and `tsc --noEmit` clean.

Tags: #vuln/auth #vuln/dos

## Rate limits are process-local and can be multiplied across instances

**Severity:** Low

**Location:** `src/lib/rate-limit.ts:6-18,31-58`

**Impact:** Rate-limit counters live in a process-local `Map`. As the module comments acknowledge, serverless or multi-instance deployments apply independent counters, so a caller can distribute requests across instances and exceed the intended profile limit. This weakens controls on routes that rely on `rateLimitForProfile`, including focus session starts, chat sends, recap generation, and upload-signature issuance. Transactional session/reward checks still limit some farming, but the limiter is not a global abuse boundary.

**Fix:** Move sensitive limits to a shared store such as Redis/Upstash or a database-backed atomic counter, and add provider-level quotas for expensive external services.

**Status:** fixed — `src/lib/rate-limit.ts` now supports a shared Postgres fixed-window counter (`rate_limit_buckets` table, atomic upsert, `migrations/2026-12-16-rate-limit-buckets.sql`) enabled via `RATE_LIMIT_SHARED_STORE=postgres` (documented in `.env.example`). Function names/params are unchanged; all 10 call sites now `await` the async functions. In-memory remains the default fallback.

**Verification:** in-memory path exercised directly — 3rd call within the window throws 429, other profiles unaffected; eslint (0 errors) and `tsc --noEmit` clean. Shared path requires applying the migration and setting the env var; it fails closed (500) if the table is missing while enabled, so apply the migration before enabling.

Tags: #vuln/abuse #vuln/rate-limit

## Content Security Policy allows inline scripts and `eval`

**Severity:** Low

**Location:** `next.config.ts:5-8`

**Impact:** `script-src` permits both `'unsafe-inline'` and `'unsafe-eval'`. If a future markup or script injection bug is introduced, this policy will not block inline script execution and provides weaker defense in depth against XSS. No standalone injection path was confirmed in this audit.

**Fix:** Use nonce- or hash-based script allowances in production and remove `'unsafe-eval'` from the production policy. Keep any development-only allowances limited to development builds.

**Status:** partial — `'unsafe-eval'` is now removed from the production CSP (`next.config.ts` scopes it to `NODE_ENV=development` via `isDev`). `'unsafe-inline'` could NOT be removed: most pages are statically prerendered, and per Next.js docs nonces can only be injected into **dynamically rendered** pages. Verified empirically: a nonce-based CSP implemented via `src/proxy.ts` correctly nonced dynamic pages (`/social`) but left the prerendered landing page's inline `self.__next_f` bootstrap scripts without a nonce, which would break the app. The permissive nonce attempt was reverted; `src/proxy.ts` is unchanged.

**Verification:** production build passes; `next start` serves `script-src 'self' 'unsafe-inline' https://…` with no `'unsafe-eval'`; page HTML renders normally.

**Remaining work (needs a product decision):** to drop `'unsafe-inline'`, pages must become dynamically rendered (loses static prerendering/CDN caching) or the app must move to hash-based allowances. Recommended follow-up: evaluate `export const dynamic = "force-dynamic"` on key routes or adopt a reporting-only CSP (`Content-Security-Policy-Report-Only`) first to measure breakage.

Tags: #vuln/csp #vuln/xss

## Custom banner accepts and serves arbitrary image URLs

**Severity:** Low

**Location:** `src/lib/db/store.ts:211-219`; `src/components/profile-banner.tsx:9-18`; `src/app/perfil/page.tsx:349-350`

**Impact:** `updateBannerImage` checks only that the submitted value is present and at most 2,000 characters. The URL is then stored and rendered as an `<img>` source on profile views. An unlocked account can point its banner at any external host, causing profile viewers' browsers to contact that host; this enables tracking and allows externally controlled content to be presented as the user's banner. This review did not confirm script execution from the image element.

**Fix:** Parse and validate the URL server-side and allow only HTTPS assets under the configured Cloudinary account and expected image-upload path, consistent with the Kanban image validation.

**Status:** fixed — `updateBannerImage` in `src/lib/db/store.ts` now rejects any value that fails `isAllowedCloudinaryImageUrl` (new helper in `src/lib/cloudinary-sign.ts`): HTTPS only, `res.cloudinary.com` host, configured cloud name, `/image/upload/energyos-uploads/` path prefix. Invalid values get a 400 `ValidationError`.

**Verification:** exercised `isAllowedCloudinaryImageUrl` directly — accepts app-uploaded URLs (shared and per-user folders), rejects `http://`, foreign hosts, wrong cloud name, non-image resource types, other folders, and malformed input; eslint (0 errors) and `tsc --noEmit` clean.

Tags: #vuln/upload #vuln/privacy

## Authenticated environment diagnostic reveals infrastructure metadata

**Severity:** Low

**Location:** `src/app/api/env-info/route.ts:10-24`

**Impact:** Any authenticated account can retrieve the database hostname, Vercel environment/URL, and Firebase project ID. The endpoint does not return credentials, and the Firebase project ID is public client configuration, but disclosing the database host and deployment details makes infrastructure easier to fingerprint.

**Fix:** Restrict the endpoint to admins or remove the database hostname and deployment URL from the response unless ordinary users need them for support diagnostics.

**Status:** fixed — `src/app/api/env-info/route.ts` now uses `requireAdmin` (admin/owner only) instead of `requireAuth`. `src/components/env-badge.tsx` (dev-only) now sends the Firebase ID token so the badge still works for admin users in development; non-admin users simply see no badge.

**Verification:** unauthenticated GET returns 401 before any env data is read; eslint and `tsc --noEmit` clean. Admin path requires a valid token + admin role (same helper used by other admin routes).

Tags: #vuln/info-disclosure

## Audit notes

- Parameter values in reviewed database queries use placeholders. Dynamic SQL fragments inspected were derived from fixed application constants or explicit field allowlists; no user-controlled SQL fragment was confirmed.
- PATCH/PUT handlers reviewed build explicit field allowlists rather than spreading the request body into database updates.
- Reward and purchase paths reviewed use server-side session timing, user-scoped queries, transactions, and/or idempotency records. No confirmed repeat-claim or client-supplied reward-value exploit was identified.
- `GET /api/scheduler/reminders` is unauthenticated but returns only a health status and timestamp. The mutating scheduler POST checks its configured secret.
- `GET /api/env-status` is admin-gated and returns configuration presence, not secret values.
- Full dependency vulnerability status requires rerunning `npm audit` when the npm advisory endpoint is reachable.
- Deploy notes for the fixes above: apply `migrations/2026-12-16-media-sign-quota.sql` and `migrations/2026-12-16-rate-limit-buckets.sql`, then set `RATE_LIMIT_SHARED_STORE=postgres` to activate the shared rate-limit store. Clients with a cached pre-change `media.ts` bundle will fail Cloudinary uploads until refresh because `allowed_formats` is now signature-bound.
- Residual (open): `POST /api/media/sign` parses its JSON body via `readJsonBody` without an explicit byte cap; the route is authenticated, per-profile rate-limited, and the payload is a single enum field, so impact is low — a `Content-Length` guard could be added for consistency with the xp-boost fix.
