# Google Calendar Sync Setup Guide

## What You Have

✅ **Client ID**: `807689159755-7p0hvtlar6ol1ncd1kotqe28tgt719mp.apps.googleusercontent.com`

## What You Need

You need **3 more things** to complete the setup:

### 1. **Client Secret**
- Go to [Google Cloud Console](https://console.cloud.google.com/)
- Select your project
- Go to **APIs & Services > Credentials**
- Find your OAuth 2.0 Client ID (the one ending in `.apps.googleusercontent.com`)
- Click on it to open details
- Copy the **Client Secret** value
- Add to `.env.local`:
  ```
  GOOGLE_CLIENT_SECRET=<paste-here>
  ```

### 2. **Redirect URI**
- In the same OAuth client details page, find **Authorized redirect URIs**
- Add this URI (already in `.env.local`):
  ```
  http://localhost:3000/api/calendar/google/callback
  ```
- **For production**, change to your actual domain:
  ```
  https://yourdomain.com/api/calendar/google/callback
  ```

### 3. **Encryption Key**
- Generate a 32-byte encryption key for storing Google tokens securely:
  ```bash
  openssl rand -hex 32
  ```
- Copy the output and add to `.env.local`:
  ```
  GOOGLE_TOKEN_ENC_KEY=<paste-here>
  ```

## Updated `.env.local`

Your `.env.local` should now have:

```env
# ── Google Calendar Sync (Premium) ──
GOOGLE_CLIENT_ID=807689159755-7p0hvtlar6ol1ncd1kotqe28tgt719mp.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<your-client-secret>
GOOGLE_REDIRECT_URI=http://localhost:3000/api/calendar/google/callback
GOOGLE_TOKEN_ENC_KEY=<your-32-byte-hex-key>
```

## Database Setup

The migration `2026-12-07-google-calendar-sync.sql` creates the required tables:
- `calendar_connections` — OAuth tokens (encrypted)
- `calendar_event_map` — energyOS ↔ Google event mapping
- `external_calendar_events` — Read-only cache of Google events

**Apply the migration manually** (until auto-runner is ready):

```bash
# Connect to your database
psql $DATABASE_URL < migrations/2026-12-07-google-calendar-sync.sql
```

Or in Neon SQL Editor, copy-paste the contents of `migrations/2026-12-07-google-calendar-sync.sql`.

## Testing Locally

1. **Restart your dev server**:
   ```bash
   npm run dev
   ```

2. **Go to Settings > Integrations**:
   - You should see the "Google Calendar" card
   - If you're Premium (or have `DEV_PREMIUM_TOOLS=true`), click **"Conectar Google"**

3. **OAuth Flow**:
   - You'll be redirected to Google's consent screen
   - Grant permissions for Calendar access
   - You'll be redirected back to Settings with status "Conectado"

4. **First Sync**:
   - Click **"Sincronizar agora"** to pull your Google Calendar events
   - Events appear in the Planner as read-only
   - Your energyOS plans sync to a dedicated "energyOS" calendar in Google

## What Happens After Connection

### Push (energyOS → Google)
- Your weekly plans appear as events in Google Calendar
- A dedicated "energyOS" calendar is created automatically
- Each plan occurrence = one event (no recurring rules)
- Edits/deletes propagate per occurrence

### Pull (Google → energyOS)
- Events from your **primary** Google Calendar are cached
- Displayed read-only in the Planner
- Incremental sync via `syncToken` (efficient)
- Full resync on token expiry

## Troubleshooting

### "Google OAuth não configurado"
- Check all 3 env vars are set: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- Restart dev server after updating `.env.local`

### "Última sync falhou"
- Check the error message in Settings
- Common: token expired → refresh automatically on next sync
- Revoke access in [myaccount.google.com](https://myaccount.google.com) and reconnect

### "Premium required"
- Google Calendar sync is a Premium feature
- Set `DEV_PREMIUM_TOOLS=true` in `.env.local` for testing
- Or purchase Premium at `/premium`

### Events not syncing
- Click **"Sincronizar agora"** manually
- Check browser console for errors
- Verify database migration was applied

## Production Checklist

- [ ] Set `GOOGLE_REDIRECT_URI` to your production domain
- [ ] Generate a strong `GOOGLE_TOKEN_ENC_KEY` (32 bytes)
- [ ] Add production domain to Google OAuth authorized URIs
- [ ] Apply database migration to production database
- [ ] Test full OAuth flow on production domain
- [ ] Monitor sync errors in Settings

## API Endpoints

- `GET /api/calendar/google/connect` — Start OAuth flow
- `GET /api/calendar/google/callback` — OAuth callback (automatic)
- `GET /api/calendar/google/status` — Check connection status
- `POST /api/calendar/google/status` — Sync/pause/resume/disconnect actions
- `GET /api/calendar/events` — List synced events

## Files Involved

- **Routes**: `src/app/api/calendar/google/`
- **Sync Engine**: `src/lib/calendar-sync.ts`
- **Encryption**: `src/lib/calendar-crypto.ts`
- **OAuth State**: `src/lib/calendar-oauth-state.ts`
- **UI Component**: `src/components/settings/google-calendar-card.tsx`
- **Settings Page**: `src/app/configuracoes/page.tsx`
- **Database**: `migrations/2026-12-07-google-calendar-sync.sql`

---

**Next Steps**: Get your Client Secret from Google Cloud Console and add it to `.env.local`, then restart your dev server!
