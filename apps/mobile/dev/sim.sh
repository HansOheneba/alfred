#!/usr/bin/env bash
# Puts the current JavaScript into an app already built for the simulator, and opens it. A native change needs a full build.
#   dev/sim.sh <path to Alfred.app> <simulator id>
set -euo pipefail
cd "$(dirname "$0")/.."
export EXPO_PUBLIC_API_URL=${EXPO_PUBLIC_API_URL:-http://localhost:3011} EXPO_PUBLIC_SUPABASE_URL=${EXPO_PUBLIC_SUPABASE_URL:-http://localhost:3011} EXPO_PUBLIC_SUPABASE_KEY=${EXPO_PUBLIC_SUPABASE_KEY:-made-up-key}
npx expo export:embed --platform ios --dev false --minify true --bytecode true --reset-cache --entry-file node_modules/expo-router/entry.js --bundle-output "$1/main.jsbundle" --assets-dest "$1" >/dev/null
codesign --force --sign - --preserve-metadata=entitlements "$1" 2>/dev/null
xcrun simctl install "$2" "$1"
xcrun simctl launch --terminate-running-process "$2" com.designtechie.alfred
