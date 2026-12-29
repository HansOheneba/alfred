import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

export function SegmentedControl({ values, selectedIndex = 0, enabled = true, onChange, onValueChange, style }) {
  const dark = useColorScheme() === 'dark';
  return (
    <View role="radiogroup" style={[styles.track, { backgroundColor: dark ? '#39393d' : '#eeeeef' }, style]}>
      {values.map((value, index) => (
        <Pressable
          key={value}
          role="radio"
          aria-checked={index === selectedIndex}
          disabled={!enabled}
          onPress={() => {
            onChange?.({ nativeEvent: { selectedSegmentIndex: index, value } });
            onValueChange?.(value);
          }}
          style={[styles.part, index === selectedIndex && { backgroundColor: dark ? '#6c6c71' : '#ffffff' }]}>
          <Text style={{ fontSize: 14, fontWeight: index === selectedIndex ? '600' : '500', color: dark ? '#ffffff' : '#000000' }}>{value}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default SegmentedControl;

const styles = StyleSheet.create({
  track: { flexDirection: 'row', height: 32, borderRadius: 16, padding: 2 },
  part: { flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
