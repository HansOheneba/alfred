import { useEffect, useState } from 'react';
import { View } from 'react-native';

const drawn = new Set();

/** The mock server draws the real SF Symbol on a Mac, and it is tinted here as a mask. */
export function SymbolView({ name, size = 24, weight, tintColor = '#007aff', style, fallback, resizeMode, scale, type, colors, animationSpec, ...rest }) {
  const symbol = typeof name === 'object' ? name.ios : name;
  const picture = `/__symbol/${encodeURIComponent(symbol)}@${typeof weight === 'string' ? weight : 'regular'}.png`;
  const [ready, setReady] = useState(null);
  // Asked for with fetch, so a picture of the screen waits for it.
  useEffect(() => {
    if (!symbol || drawn.has(picture)) return;
    void fetch(picture).then(() => {
      drawn.add(picture);
      setReady(picture);
    });
  }, [symbol, picture]);
  if (!symbol) return fallback ?? null;
  const mask = ready === picture || drawn.has(picture) ? `url("${picture}") center / contain no-repeat` : 'linear-gradient(transparent, transparent)';
  return (
    <View {...rest} style={[{ width: size, height: size }, style]}>
      <div aria-hidden data-symbol={symbol} style={{ width: '100%', height: '100%', backgroundColor: tintColor ?? '#007aff', mask, WebkitMask: mask }} />
    </View>
  );
}
