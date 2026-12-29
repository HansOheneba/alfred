import { View } from 'react-native';

/** The mock server draws the real SF Symbol on a Mac, and it is tinted here as a mask. */
export function SymbolView({ name, size = 24, weight, tintColor = '#007aff', style, fallback, resizeMode, scale, type, colors, animationSpec, ...rest }) {
  const symbol = typeof name === 'object' ? name.ios : name;
  if (!symbol) return fallback ?? null;
  const mask = `url("/__symbol/${encodeURIComponent(symbol)}@${typeof weight === 'string' ? weight : 'regular'}.png") center / contain no-repeat`;
  return (
    <View {...rest} style={[{ width: size, height: size }, style]}>
      <div aria-hidden data-symbol={symbol} style={{ width: '100%', height: '100%', backgroundColor: tintColor ?? '#007aff', mask, WebkitMask: mask }} />
    </View>
  );
}
