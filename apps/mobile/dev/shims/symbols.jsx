import { useEffect, useState } from 'react';
import { View } from 'react-native';

const loads = new Map();

async function load(picture) {
  const response = await fetch(picture);
  return response.ok ? `data:image/png;base64,${btoa(String.fromCharCode(...new Uint8Array(await response.arrayBuffer())))}` : null;
}

/** The mock server draws the real SF Symbol on a Mac, and it is tinted here as a mask. */
export function SymbolView({ name, size = 24, weight, tintColor = '#007aff', style, fallback, resizeMode, scale, type, colors, animationSpec, ...rest }) {
  const symbol = typeof name === 'object' ? name.ios : name;
  const picture = symbol ? `/__symbol/${encodeURIComponent(symbol)}@${typeof weight === 'string' ? weight : 'regular'}.png` : null;
  const [drawn, setDrawn] = useState(null);
  // Fetched and kept in memory, so a picture of the screen waits for it and never catches it half loaded.
  useEffect(() => {
    if (!picture) return;
    let live = true;
    if (!loads.has(picture)) loads.set(picture, load(picture));
    void loads.get(picture).then((data) => live && setDrawn(data));
    return () => {
      live = false;
    };
  }, [picture]);
  if (!symbol) return fallback ?? null;
  const mask = drawn ? `url("${drawn}") center / contain no-repeat` : 'linear-gradient(transparent, transparent)';
  return (
    <View {...rest} style={[{ width: size, height: size }, style]}>
      <div aria-hidden data-symbol={symbol} style={{ width: '100%', height: '100%', backgroundColor: tintColor ?? '#007aff', mask, WebkitMask: mask }} />
    </View>
  );
}
