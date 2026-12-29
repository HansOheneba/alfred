import { Pressable, StyleSheet, View, useColorScheme } from 'react-native';

export default function Switch({ value = false, disabled = false, onValueChange, trackColor, thumbColor, ios_backgroundColor, style, ...rest }) {
  const dark = useColorScheme() === 'dark';
  const off = trackColor?.false ?? ios_backgroundColor ?? (dark ? '#39393d' : '#e9e9ea');
  return (
    <Pressable
      {...rest}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange?.(!value)}
      style={[styles.track, { backgroundColor: value ? (trackColor?.true ?? '#34c759') : off, opacity: disabled ? 0.5 : 1 }, style]}>
      <View style={[styles.thumb, { left: value ? 22 : 2, backgroundColor: thumbColor ?? '#ffffff' }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: 63, height: 28, borderRadius: 14 },
  thumb: { position: 'absolute', top: 2, width: 39, height: 24, borderRadius: 12, boxShadow: '0 1px 3px rgba(0,0,0,0.2)' },
});
