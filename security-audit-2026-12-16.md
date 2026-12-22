# Security Audit — energyOS — 2026-12-16

## Summary

| Finding | Severity | Status |
|---|---|---|
| Signed Cloudinary uploads lack server-enforced media limits and per-user quotas | Medium | open |
| Kanban image handler parses multipart data before enforcing the file-size limit | Medium | open |
| XP boost purchase parses an unauthenticated request body before authentication | Medium | open |
| Rate limits are process-local and can be multiplied across instances | Low | open |
| Content Security Policy allows inline scripts and `eval` | Low | open |
| Custom banner accepts and serves arbitrary image URLs | Low | open |
| Authenticated environment diagnostic reveals infrastructure metadata | Low | open |

**Dependency audit:** `npm audit --json` could not reach `https://registry.npmjs.org/-/npm/v1/security/advisories/bulk`; dependency risk is **unverified**, not clear. No dependencies were installed or changed.

**Coverage:** Static review covered 164 route handlers under `src/app/api`, shared authentication and authorization helpers, database query construction, reward and purchase paths, upload flows, environment diagnostics, CORS/CSP configuration, and likely credential patterns in source/config examples. API routes consistently call server-side auth or role helpers, except routes with a separate purpose: the signed Kiwify webhook, signed scheduler endpoint, signed OAuth callback, and unauthenticated scheduler health response. Admin endpoints use server-side `requireAdmin`/`requireOwner` checks. Group, direct-message, and focus-room operations reviewed enforce membership, friendship, ownership, or host checks in their database layer. No confirmed SQL injection, mass assignment, cross-user IDOR, or secret-value leak was identified in this static pass. Firebase client API keys in environment examples are public client configuration, not server credentials.

## Signed Cloudinary uploads lack server-enforced media limits and per-user quotas

**Severity:** Medium

**Location:** `src/app/api/media/sign/route.ts:20-40`; `src/lib/cloudinary-sign.ts:14-16`; `src/lib/media.ts:27-75`

**Impact:** Any authenticated account can obtain signed upload parameters for the shared `energyos-uploads` folder. The signature covers only `folder` and `timestamp`; file type and the client-side 20 MB cap are not enforced by the signing endpoint or by an upload proxy. A caller can bypass browser validation and upload directly to Cloudinary, potentially creating oversized or unwanted assets and consuming the app's storage/transform quota. The per-profile limit only limits signature requests on one server instance and does not establish an upload quota.

**Fix:** Apply provider-side upload restrictions (allowed formats and maximum bytes) that are cryptographically bound to each upload, use per-user folders and quotas, and enforce request volume globally. Consider proxying uploads through a size-limited server endpoint if Cloudinary cannot enforce the required constraints for this flow.

Tags: #vuln/abuse #vuln/upload

## Kanban image handler parses multipart data before enforcing the file-size limit

**Severity:** Medium

**Location:** `src/app/api/kanban/task-image/route.ts:23-42`

**Impact:** The handler calls `request.formData()` and reads the file into memory before checking `MAX_IMAGE_SIZE`. An authenticated caller can send a very large multipart body, forcing the server to parse and buffer it before the 5 MB check runs. This can consume memory and CPU and may degrade or exhaust an application instance. The later MIME and magic-byte checks do not protect this parsing step.

**Fix:** Enforce a request-body limit before multipart parsing, reject oversized `Content-Length` values, and use a streaming multipart parser with a hard byte limit. Keep the existing MIME and file-signature checks after the size guard.

Tags: #vuln/upload #vuln/dos

## XP boost purchase parses an unauthenticated request body before authentication

**Severity:** Medium

**Location:** `src/app/api/store/xp-boost/route.ts:48-68`

**Impact:** The POST handler calls `request.json()` and validates the payload before it calls `requireAuth`. An unauthenticated caller can therefore make the server consume and parse an arbitrarily large JSON body before the request is rejected. Repeated large requests can waste memory and CPU. The purchase itself is authenticated and transactionally validated; this finding concerns pre-authentication resource consumption.

**Fix:** Authenticate before reading the body, and apply a strict request-body size limit before JSON parsing.

Tags: #vuln/auth #vuln/dos

## Rate limits are process-local and can be multiplied across instances

**Severity:** Low

**Location:** `src/lib/rate-limit.ts:6-18,31-58`

**Impact:** Rate-limit counters live in a process-local `Map`. As the module comments acknowledge, serverless or multi-instance deployments apply independent counters, so a caller can distribute requests across instances and exceed the intended profile limit. This weakens controls on routes that rely on `rateLimitForProfile`, including focus session starts, chat sends, recap generation, and upload-signature issuance. Transactional session/reward checks still limit some farming, but the limiter is not a global abuse boundary.

**Fix:** Move sensitive limits to a shared store such as Redis/Upstash or a database-backed atomic counter, and add provider-level quotas for expensive external services.

Tags: #vuln/abuse #vuln/rate-limit

## Content Security Policy allows inline scripts and `eval`

**Severity:** Low

**Location:** `next.config.ts:5-8`

**Impact:** `script-src` permits both `'unsafe-inline'` and `'unsafe-eval'`. If a future markup or script injection bug is introduced, this policy will not block inline script execution and provides weaker defense in depth against XSS. No standalone injection path was confirmed in this audit.

**Fix:** Use nonce- or hash-based script allowances in production and remove `'unsafe-eval'` from the production policy. Keep any development-only allowances limited to development builds.

Tags: #vuln/csp #vuln/xss

## Custom banner accepts and serves arbitrary image URLs

**Severity:** Low

**Location:** `src/lib/db/store.ts:211-219`; `src/components/profile-banner.tsx:9-18`; `src/app/perfil/page.tsx:349-350`

**Impact:** `updateBannerImage` checks only that the submitted value is present and at most 2,000 characters. The URL is then stored and rendered as an `<img>` source on profile views. An unlocked account can point its banner at any external host, causing profile viewers' browsers to contact that host; this enables tracking and allows externally controlled content to be presented as the user's banner. This review did not confirm script execution from the image element.

**Fix:** Parse and validate the URL server-side and allow only HTTPS assets under the configured Cloudinary account and expected image-upload path, consistent with the Kanban image validation.

Tags: #vuln/upload #vuln/privacy

## Authenticated environment diagnostic reveals infrastructure metadata

**Severity:** Low

**Location:** `src/app/api/env-info/route.ts:10-24`

**Impact:** Any authenticated account can retrieve the database hostname, Vercel environment/URL, and Firebase project ID. The endpoint does not return credentials, and the Firebase project ID is public client configuration, but disclosing the database host and deployment details makes infrastructure easier to fingerprint.

**Fix:** Restrict the endpoint to admins or remove the database hostname and deployment URL from the response unless ordinary users need them for support diagnostics.

Tags: #vuln/info-disclosure

## Audit notes

- Parameter values in reviewed database queries use placeholders. Dynamic SQL fragments inspected were derived from fixed application constants or explicit field allowlists; no user-controlled SQL fragment was confirmed.
- PATCH/PUT handlers reviewed build explicit field allowlists rather than spreading the request body into database updates.
- Reward and purchase paths reviewed use server-side session timing, user-scoped queries, transactions, and/or idempotency records. No confirmed repeat-claim or client-supplied reward-value exploit was identified.
- `GET /api/scheduler/reminders` is unauthenticated but returns only a health status and timestamp. The mutating scheduler POST checks its configured secret.
- `GET /api/env-status` is admin-gated and returns configuration presence, not secret values.
- Full dependency vulnerability status requires rerunning `npm audit` when the npm advisory endpoint is reachable.
