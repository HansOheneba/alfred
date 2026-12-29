import { useEffect } from 'react';
import { View } from 'react-native';

const { top, bottom } = globalThis.__PHONE__ ?? { top: 54, bottom: 34 };

export function NativeSafeAreaProvider({ children, style, onInsetsChange }) {
  useEffect(() => {
    const tell = () =>
      onInsetsChange({ nativeEvent: { insets: { top, bottom, left: 0, right: 0 }, frame: { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight } } });
    tell();
    window.addEventListener('resize', tell);
    return () => window.removeEventListener('resize', tell);
  }, [onInsetsChange]);
  return <View style={style}>{children}</View>;
}
