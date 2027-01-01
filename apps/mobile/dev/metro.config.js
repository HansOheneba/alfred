/** Only for pictures: `dev/lib/bundle.mjs` points Expo here, so the iPhone app never sees these stand-ins. */
const { FileStore } = require('@expo/metro-config/file-store');
const { getDefaultConfig } = require('expo/metro-config');
const os = require('node:os');
const path = require('node:path');

const config = getDefaultConfig(path.join(__dirname, '..'));
const shims = path.join(__dirname, 'shims');
const SHIMS = {
  '../../modules/log-with-alfred': 'log-with-alfred',
  '@expo/ui/community/datetime-picker': 'datetime-picker',
  '@expo/ui/community/menu': 'menu',
  '@expo/ui/community/segmented-control': 'segmented-control',
  '@expo/ui/swift-ui': 'swift-ui',
  'expo-file-system': 'file-system',
  'expo-glass-effect': 'glass-effect',
  'expo-notifications': 'notifications',
  'expo-secure-store': 'secure-store',
  'expo-status-bar': 'status-bar',
  'expo-symbols': 'symbols',
  'react-native-web/dist/exports/Alert': 'alert',
  'react-native-web/dist/exports/Modal': 'modal',
  'react-native-web/dist/exports/RefreshControl': 'refresh-control',
  'react-native-web/dist/exports/StatusBar': 'status-bar',
  'react-native-web/dist/exports/Switch': 'switch',
};
const INSIDE = [
  { from: `${path.sep}src${path.sep}components`, ends: '/glass-tabs', shim: 'glass-tabs' },
  { from: `${path.sep}native-tabs${path.sep}`, ends: '/NativeTabsView', shim: 'tabs' },
  { from: `expo-router${path.sep}build`, ends: './SafeAreaProvider', shim: 'router-safe-area' },
  { from: 'react-native-safe-area-context', ends: '/NativeSafeAreaProvider', shim: 'safe-area' },
];

config.cacheStores = [new FileStore({ root: path.join(os.tmpdir(), 'alfred-pictures-metro') })];
config.resolver.resolveRequest = (context, name, platform) => {
  const from = context.originModulePath;
  const shim = platform === 'web' && !from.startsWith(shims) && (SHIMS[name] ?? INSIDE.find((item) => from.includes(item.from) && name.endsWith(item.ends))?.shim);
  return shim ? { type: 'sourceFile', filePath: path.join(shims, `${shim}.jsx`) } : context.resolveRequest(context, name, platform);
};

module.exports = config;
