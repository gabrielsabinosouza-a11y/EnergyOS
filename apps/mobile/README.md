# EnergyOS Mobile

Native mobile client for EnergyOS, built with Expo, React Native, TypeScript, and Expo Router. It is an npm workspace alongside the root web app and consumes framework-independent types and rules from `packages/energy-domain`.

The app includes Firebase email/password authentication and native screens for
the daily dashboard, weekly planning, focus sessions and rooms, friends and
groups, direct and group text chat, profile and settings, goals, reports,
achievements, league standings, aura selection and growth artwork, the store,
and the focus garden. All product state is read from or written through the
authenticated EnergyOS HTTP API; the mobile app never connects directly to
PostgreSQL. Remaining parity gaps and native-only integration work are listed
in [`FEATURE_PARITY.md`](./FEATURE_PARITY.md).

## Configure and run

Keep API and Expo in separate terminals. From the repository root, install the
workspace dependencies and start the existing Next.js API:

```sh
npm install
npm run dev
```

The mobile app reads `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_FIREBASE_*`
from the ignored `apps/mobile/.env.local`. These must contain client-public
configuration only; never put database URLs, service-role credentials,
OAuth client secrets, or payment secrets in this file. Restart Expo after
changing environment values.

If Expo reports `[mobile-api]` with `Failed to fetch`, the API host is not
reachable; the message does not by itself indicate an authentication failure.
Start the root Next.js server first and check that its configured host/port is
listening.

For Expo web on the same computer, point the API base URL to the local Next.js
server. For a physical phone, use the development computer's LAN address and
ensure the API server is reachable through the firewall; `localhost` on the
phone refers to the phone itself. Android emulators can reach the host computer
through `10.0.2.2`.

Install **Expo Go** on an Android phone, connect it to the same Wi-Fi network,
then run this from the repository root in another terminal:

```sh
npm run start --workspace=apps/mobile -- --lan
```

Scan the QR code with Expo Go. If the phone cannot reach the computer over LAN,
check firewall/router isolation or use Expo's tunnel option. No Android Studio,
local Android SDK, or authored Kotlin/Java is required for this Expo Go
workflow. iOS physical-device development with Expo Go requires a compatible
iPhone; local iOS simulator builds require macOS.

For Expo web, the API allows localhost and private-LAN origins in development. If hosting the web app separately in production, set `MOBILE_WEB_ORIGINS` on the API server to its exact origin (comma-separated for multiple origins).

## Project layout

- `src/app/` contains Expo Router routes and layouts.
- `src/shared/components/` contains mobile primitives and accessible loading/error/empty states.
- `src/shared/api/` contains the typed bearer-token API transport and error types.
- `src/features/energy/` contains native aura selection and artwork rendering;
  its generated static registry is maintained by `npm run assets:characters`.
- `assets/energyos/characters/` contains resized copies of the web character and
  seasonal artwork; shared definitions and progression rules live in
  `packages/energy-domain/`.
- `src/auth/` contains Firebase initialization and session state.
- `src/constants/theme.ts` contains native tokens based on the web palette.
- `src/features/` contains feature-specific native UI and logic; shared API and
  authentication code remains under `src/shared/api/` and `src/auth/`.
- `app.config.ts` contains Expo app configuration.

## Commands

```sh
npm run dev
npm run start --workspace=apps/mobile -- --lan
npm run assets:characters --workspace=apps/mobile
npm exec --workspace=apps/mobile -- tsc --noEmit
npm run lint --workspace=apps/mobile
```

Expo Go is being used for this bootstrap. A development build will be needed later only if a required native module or configuration is not included in Expo Go.
