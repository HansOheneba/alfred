import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Alfred } from '@/components/art/alfred';
import { Corners } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

type State = 'on' | 'off' | 'problem';

const LABELS: Record<State, string> = {
  on: 'Your texts reach Alfred',
  off: 'Your texts don’t go to Alfred yet',
  problem: 'Your texts aren’t reaching Alfred',
};
const MARKS: Record<State, string> = { on: 'M5 10.5L8.5 14L15.5 6.5', off: 'M10 5V15M5 10H15', problem: 'M10 5V10.5M10 14.5V14.6' };
const RINGS = [
  { size: 150, opacity: 0.16 },
  { size: 230, opacity: 0.1 },
  { size: 320, opacity: 0.06 },
];

export function TextsToAlfred({ state }: { state: State }) {
  const palette = usePalette();
  const on = state === 'on';
  const faded = state === 'off' && styles.faded;
  const mark = { on: palette.income, off: palette.faint, problem: palette.danger }[state];
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={LABELS[state]} style={[styles.box, { backgroundColor: palette.accentSoft }]}>
      <View style={styles.art}>
        {RINGS.map(({ size, opacity }) => (
          <View key={size} style={[styles.ring, { left: 268 - size / 2, top: 88 - size / 2, width: size, height: size, opacity, borderColor: palette.accent }]} />
        ))}
        <Svg width={126} height={2.5} viewBox="0 0 126 2.5" style={styles.line}>
          <Path
            d="M1.25 1.25H124.75"
            stroke={on ? palette.accent : palette.faint}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray={on ? undefined : [1.0292, 7.2042]}
            strokeDashoffset={on ? undefined : 0.5146}
          />
        </Svg>
        <View style={[styles.tile, styles.texts, faded]}>
          <Svg width={42} height={42} viewBox="0 0 42 42">
            <Path fill="#ffffff" d="M21 6C11.6 6 4 12.3 4 20C4 24.6 6.7 28.7 10.9 31.2C10.7 33.4 9.7 35.3 8.2 36.7C11.8 36.7 15 35.4 17.2 33.6C18.4 33.8 19.7 34 21 34C30.4 34 38 27.7 38 20C38 12.3 30.4 6 21 6Z" />
            <Path d="M13 17H29M13 23H23" stroke="#25b84f" strokeWidth={2.6} strokeLinecap="round" />
          </Svg>
        </View>
        <View style={[styles.tile, styles.alfred, { backgroundImage: `linear-gradient(160deg, ${palette.heroTop} 8.5%, ${palette.heroBottom} 70.8%)` }, faded]}>
          <Alfred size={56} />
        </View>
        <View style={[styles.state, { backgroundColor: palette.accentSoft }]}>
          <View style={[styles.mark, { backgroundColor: mark }]}>
            <Svg width={20} height={20} viewBox="0 0 20 20">
              <Path d={MARKS[state]} stroke={palette.surface} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', height: 176, borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center' },
  art: { width: 358, height: 176 },
  ring: { position: 'absolute', borderWidth: 1, borderRadius: Corners.pill },
  line: { position: 'absolute', left: 120, top: 85.5 },
  tile: { position: 'absolute', top: 52, width: 72, height: 72, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  texts: { left: 48, backgroundImage: 'linear-gradient(180deg, #61e380 0%, #21b84f 100%)' },
  alfred: { left: 238 },
  faded: { opacity: 0.55 },
  state: { position: 'absolute', left: 157, top: 66, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  mark: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
