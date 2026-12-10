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

By default it calls production. Point it somewhere else with
`EXPO_PUBLIC_API_URL`, e.g. `EXPO_PUBLIC_API_URL=https://alfred-staging.designtechie.com npx expo run:ios`.
The EAS `development` and `preview` builds use staging; `production` uses the live app.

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
2. Sign-in: Supabase session in SecureStore, Bearer token support on the API.
3. Chat with Alfred, with the streamed steps.
4. Dashboard, Activity, Budgets, Settings.
5. TestFlight.
6. Push notifications (APNs), if push is on in production.
