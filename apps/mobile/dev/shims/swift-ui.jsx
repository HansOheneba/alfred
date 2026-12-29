import { StyleSheet, View } from 'react-native';

export const Host = ({ children, style }) => <View style={style}>{children}</View>;

/** Bars only, up and down from the middle, which is all the app draws. */
export function Chart({ data, barStyle }) {
  const columns = [...new Set(data.map((point) => point.x))];
  const { cornerRadius = 0, width } = barStyle ?? {};
  return (
    <View style={styles.chart}>
      {columns.map((x) => (
        <View key={x} style={styles.column}>
          {data
            .filter((point) => point.x === x)
            .map((point, index) => (
              <View
                key={index}
                style={{
                  position: 'absolute', width: width ?? '62%', height: `${Math.abs(point.y) * 50}%`, backgroundColor: point.color, borderRadius: cornerRadius,
                  ...(point.y >= 0 ? { bottom: '50%' } : { top: '50%' }),
                }}
              />
            ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { flex: 1, flexDirection: 'row' },
  column: { flex: 1, alignItems: 'center' },
});
