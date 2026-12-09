# Google Calendar Integration Checklist

## ✅ Already Done

- [x] Client ID configured: `807689159755-7p0hvtlar6ol1ncd1kotqe28tgt719mp.apps.googleusercontent.com`
- [x] Redirect URI set: `http://localhost:3000/api/calendar/google/callback`
- [x] Backend API routes implemented (`src/app/api/calendar/google/`)
- [x] Sync engine ready (`src/lib/calendar-sync.ts`)
- [x] Encryption library ready (`src/lib/calendar-crypto.ts`)
- [x] OAuth state signing ready (`src/lib/calendar-oauth-state.ts`)
- [x] UI component integrated (`src/components/settings/google-calendar-card.tsx`)
- [x] Settings page updated with Google Calendar card
- [x] Database migration created (`migrations/2026-12-07-google-calendar-sync.sql`)

## ⏳ Still Need To Do

### Step 1: Get Client Secret from Google Cloud Console
- [ ] Go to https://console.cloud.google.com/
- [ ] Select your project
- [ ] Navigate to **APIs & Services > Credentials**
- [ ] Click on your OAuth 2.0 Client ID
- [ ] Copy the **Client Secret** value
- [ ] Add to `.env.local`:
  ```
  GOOGLE_CLIENT_SECRET=<your-secret-here>
  ```

### Step 2: Generate Encryption Key
- [ ] Run in terminal:
  ```bash
  openssl rand -hex 32
  ```
- [ ] Copy the output (64 hex characters)
- [ ] Add to `.env.local`:
  ```
  GOOGLE_TOKEN_ENC_KEY=<paste-output-here>
  ```

### Step 3: Apply Database Migration
- [ ] Connect to your database (Neon or local PostgreSQL)
- [ ] Run:
  ```bash
  psql $DATABASE_URL < migrations/2026-12-07-google-calendar-sync.sql
  ```
  Or copy-paste the SQL file contents into Neon SQL Editor

### Step 4: Restart Dev Server
- [ ] Stop current `npm run dev`
- [ ] Run `npm run dev` again
- [ ] Verify no errors in console

### Step 5: Test the Integration
- [ ] Go to http://localhost:3000/configuracoes
- [ ] Navigate to **Integrações** section
- [ ] You should see "Google Calendar" card
- [ ] Click **"Conectar Google"**
- [ ] Complete OAuth flow
- [ ] Verify connection status shows "Conectado"
- [ ] Click **"Sincronizar agora"** to test sync

## 📋 Current Status

**Missing**: 
- `GOOGLE_CLIENT_SECRET` ← Get this from Google Cloud Console
- `GOOGLE_TOKEN_ENC_KEY` ← Generate with `openssl rand -hex 32`

**Database**: Not yet applied (apply migration manually)

**UI**: Ready to use once env vars are set

---

**Time to complete**: ~10 minutes

See `GOOGLE_CALENDAR_SETUP.md` for detailed instructions.
