import { StyleSheet, Text, View } from 'react-native';

/** The compact picker's pill. It shows the value; it does not open. */
export function DateTimePicker({ value, mode = 'date', themeVariant, disabled }) {
  const dark = themeVariant === 'dark';
  const text = mode === 'time' ? value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : value.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return (
    <View style={[styles.pill, { backgroundColor: dark ? '#39393d' : '#eeeeef', opacity: disabled ? 0.5 : 1 }]}>
      <Text style={{ fontSize: 17, color: dark ? '#ffffff' : '#000000' }}>{text}</Text>
    </View>
  );
}

export default DateTimePicker;

const styles = StyleSheet.create({ pill: { alignSelf: 'flex-start', height: 34, borderRadius: 17, paddingHorizontal: 12, justifyContent: 'center' } });
