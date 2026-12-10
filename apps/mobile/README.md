# Alfred for iPhone

The native Alfred app: Expo (React Native, TypeScript) with Expo Router and the
system tab bar. It talks to the same Next.js API as the web app, so the server in
the repo root is its backend. iOS first; Android can come later from this code.

v1 matches what's live on the web app in production: Alfred (chat), Dashboard,
Activity, Budgets and Settings. The bank-text automations are still being worked
out on staging and are left out for now.

## Run it

```bash
cd apps/mobile
npm install
npx expo run:ios      # builds a dev client and opens the simulator
```

By default it uses production: the live API and the live Supabase project.
Point it at staging with all three variables (they must match, since the API
checks tokens from its own Supabase project):

```bash
EXPO_PUBLIC_API_URL=https://alfred-staging.designtechie.com \
EXPO_PUBLIC_SUPABASE_URL=https://ernvtfhwxttnrqfgxsnc.supabase.co \
EXPO_PUBLIC_SUPABASE_KEY=sb_publishable_X_lwApjQR95fRNkSLVGebw_sX96taRM \
npx expo run:ios
```

The EAS `development` and `preview` builds use staging; `production` uses the live app.

## How signing in works

The app signs in the way the web app does: Alfred's `/api/auth/otp` emails a
code and Supabase checks it, or Supabase checks a password. The session lives in
the iOS Keychain (`src/lib/secure-storage.ts`). Every API call carries the access
token as `Authorization: Bearer …` (`src/lib/api.ts`), and the server's
`getAuthUser` (`lib/supabase/session.ts`) verifies it instead of a cookie.

## Checks

```bash
npm run typecheck
npm run lint
npm run doctor        # expo-doctor: SDK and dependency mismatches
```

Add packages with `npx expo install <package>` so the versions match the SDK.
`ios/` and `android/` are generated (`expo prebuild`); configure them through
`app.json` and config plugins, never by hand.

## Builds and TestFlight

EAS builds and submits (`eas.json`). It needs an Expo account linked to the
Apple developer team, then:

```bash
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios
```

## Plan

1. Setup: this app, the tab bar, EAS config. *(done)*
2. Sign-in: emailed code or password, session in the Keychain, `Authorization: Bearer` on the API. *(done)*
3. Chat with Alfred, with the streamed steps.
4. Dashboard, Activity, Budgets, Settings.
5. TestFlight.
6. Push notifications (APNs), if push is on in production.
