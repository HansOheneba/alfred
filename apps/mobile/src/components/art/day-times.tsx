import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { usePalette } from '@/lib/use-palette';

const TIMES = [
  {
    name: 'Morning',
    sky: 'linear-gradient(180deg, #ffb66b 0%, #f2607a 100%)',
    width: 1.9,
    icon: 'M3.25 19.5H22.75M6.5 15.7083C6.5 13.9844 7.18482 12.3311 8.40381 11.1121C9.62279 9.89315 11.2761 9.20833 13 9.20833C14.7239 9.20833 16.3772 9.89315 17.5962 11.1121C18.8152 12.3311 19.5 13.9844 19.5 15.7083M13 3.25V6.5M4.33333 8.66667L5.95833 10.2917M21.6667 8.66667L20.0417 10.2917',
  },
  {
    name: 'Afternoon',
    sky: 'linear-gradient(180deg, #ffd45e 0%, #ff9a2e 100%)',
    width: 1.58333,
    icon: 'M17.3333 13C17.3333 15.3932 15.3932 17.3333 13 17.3333C10.6068 17.3333 8.66667 15.3932 8.66667 13C8.66667 10.6068 10.6068 8.66667 13 8.66667C15.3932 8.66667 17.3333 10.6068 17.3333 13ZM13 3.25V5.41667M13 20.5833V22.75M3.25 13H5.41667M20.5833 13H22.75M6.06667 6.06667L7.58333 7.58333M18.4167 18.4167L19.9333 19.9333M19.9333 6.06667L18.4167 7.58333M7.58333 18.4167L6.06667 19.9333',
  },
  {
    name: 'Evening',
    sky: 'linear-gradient(180deg, #7a6bf0 0%, #33278f 100%)',
    width: 1.58333,
    icon: 'M21.6667 15.7083C20.0891 16.1567 18.4205 16.1756 16.8332 15.7631C15.2459 15.3507 13.7976 14.5217 12.6379 13.3621C11.4783 12.2024 10.6493 10.7541 10.2369 9.1668C9.82438 7.57951 9.8433 5.91086 10.2917 4.33333C8.7482 4.77202 7.34615 5.60641 6.22446 6.75382C5.10278 7.90124 4.30039 9.32184 3.89682 10.8749C3.49324 12.4279 3.50249 14.0594 3.92365 15.6077C4.3448 17.1561 5.16325 18.5675 6.29787 19.7021C7.43249 20.8368 8.84391 21.6552 10.3923 22.0764C11.9406 22.4975 13.5721 22.5068 15.1251 22.1032C16.6782 21.6996 18.0988 20.8972 19.2462 19.7755C20.3936 18.6538 21.228 17.2518 21.6667 15.7083Z',
  },
] as const;

/** Three equal columns, so labels in three equal columns below line up. */
export function DayTimes({ chosen, onChoose }: { chosen: number | null; onChoose?: (index: number) => void }) {
  const palette = usePalette();
  return (
    <View accessibilityElementsHidden={!onChoose} style={styles.row}>
      <View style={[styles.line, { backgroundColor: palette.line }]} />
      {TIMES.map(({ name, sky, width, icon }, index) => (
        <View key={name} style={styles.column}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityState={{ selected: index === chosen }}
            disabled={!onChoose}
            onPress={() => onChoose?.(index)}
            style={[styles.halo, index === chosen && { borderColor: palette.accent, backgroundColor: palette.surface }]}>
            <View style={[styles.disc, { backgroundImage: sky }]}>
              <Svg width={26} height={26} viewBox="0 0 26 26">
                <Path d={icon} stroke="#ffffff" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </Svg>
            </View>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  line: { position: 'absolute', left: '16.67%', right: '16.67%', top: 31, height: 2 },
  column: { flex: 1, alignItems: 'center' },
  halo: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  disc: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
