import { StyleSheet, View, useColorScheme } from 'react-native';

export const isLiquidGlassAvailable = () => true;
export const isGlassEffectAPIAvailable = () => true;
export const GlassContainer = ({ spacing, ...rest }) => <View {...rest} />;

/** Frosted, where the phone's also bends light at the edges. */
export function GlassView({ glassEffectStyle, tintColor, isInteractive, colorScheme, style, ...rest }) {
  const system = useColorScheme();
  const dark = (colorScheme === 'auto' || !colorScheme ? system : colorScheme) === 'dark';
  return <View {...rest} style={[styles.glass, dark ? styles.dark : styles.light, tintColor && { backgroundColor: tintColor }, style]} />;
}

const styles = StyleSheet.create({
  glass: { backdropFilter: 'blur(14px) saturate(1.6)', borderWidth: StyleSheet.hairlineWidth },
  light: { backgroundColor: 'rgba(255,255,255,0.72)', borderColor: 'rgba(0,0,0,0.06)', boxShadow: '0 6px 24px rgba(0,0,0,0.10)' },
  dark: { backgroundColor: 'rgba(44,44,46,0.66)', borderColor: 'rgba(255,255,255,0.14)', boxShadow: '0 6px 24px rgba(0,0,0,0.4)' },
});
