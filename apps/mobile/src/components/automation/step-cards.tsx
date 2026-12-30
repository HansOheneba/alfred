import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Alfred } from '@/components/art/alfred';
import { Corners } from '@/constants/theme';
import type { StepCard } from '@/lib/automation-view';
import { usePalette } from '@/lib/use-palette';

export function StepCards({ cards }: { cards: StepCard[] }) {
  const palette = usePalette();
  return (
    <View style={styles.cards}>
      {cards.map((card, index) => (
        <View
          key={card.title}
          accessible
          accessibilityLabel={`Step ${index + 1}. ${card.title}${card.line ? `. ${card.line}` : ''}`}
          style={[styles.card, { backgroundColor: palette.surface2 }]}>
          <View style={[styles.picture, { backgroundColor: palette.accentSoft }]}>
            <Picture picture={card.picture} />
          </View>
          <View style={styles.words}>
            <Text style={[styles.title, { color: palette.ink }]}>{card.title}</Text>
            {card.line ? <Text style={[styles.line, { color: palette.muted }]}>{card.line}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function TwoTaps() {
  const palette = usePalette();
  return (
    <View style={styles.taps}>
      <View accessible style={[styles.tap, { backgroundColor: palette.surface2 }]}>
        <View accessibilityElementsHidden style={styles.tapPicture}>
          <View style={[styles.add, { backgroundColor: palette.accent }]}>
            <Text style={[styles.addText, { color: palette.accentInk }]}>Add Shortcut</Text>
          </View>
        </View>
        <Text style={[styles.tapTitle, { color: palette.ink }]}>Add it</Text>
      </View>
      <View accessible style={[styles.tap, { backgroundColor: palette.surface2 }]}>
        <View style={styles.tapPicture}>
          <SwitchedOn />
        </View>
        <Text style={[styles.tapTitle, { color: palette.ink }]}>Switch it on</Text>
      </View>
    </View>
  );
}

function Picture({ picture }: { picture: StepCard['picture'] }) {
  const palette = usePalette();
  if (picture === 'messages') {
    return (
      <View style={[styles.tile, styles.messages]}>
        <Svg width={31.5} height={31.5} viewBox="0 0 42 42">
          <Path fill="#ffffff" d="M21 6C11.6 6 4 12.3 4 20C4 24.6 6.7 28.7 10.9 31.2C10.7 33.4 9.7 35.3 8.2 36.7C11.8 36.7 15 35.4 17.2 33.6C18.4 33.8 19.7 34 21 34C30.4 34 38 27.7 38 20C38 12.3 30.4 6 21 6Z" />
          <Path d="M13 17H29M13 23H23" stroke="#25b84f" strokeWidth={2.6} strokeLinecap="round" />
        </Svg>
      </View>
    );
  }
  if (picture === 'alfred') {
    return (
      <View style={[styles.tile, { backgroundImage: `linear-gradient(160deg, ${palette.heroTop} 8.5%, ${palette.heroBottom} 70.8%)` }]}>
        <Alfred size={42} />
      </View>
    );
  }
  if (picture === 'switch') return <SwitchedOn />;
  return (
    <View style={[styles.typed, { backgroundColor: palette.surface }]}>
      <Text style={[styles.typedText, { color: palette.ink }]}>{picture.typed}</Text>
    </View>
  );
}

const SwitchedOn = () => (
  <View style={styles.switch}>
    <View style={styles.knob} />
  </View>
);

const styles = StyleSheet.create({
  cards: { gap: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 96, paddingRight: 16, borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden' },
  picture: { width: 116, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2, paddingVertical: 12 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  line: { fontSize: 14, lineHeight: 19 },
  tile: { width: 54, height: 54, borderRadius: 16.5, alignItems: 'center', justifyContent: 'center' },
  messages: { backgroundImage: 'linear-gradient(180deg, #61e380 0%, #21b84f 100%)' },
  typed: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 },
  typedText: { fontSize: 17, lineHeight: 20, fontWeight: '600' },
  switch: { width: 56, height: 34, borderRadius: 17, padding: 3, alignItems: 'flex-end', backgroundColor: '#34c759' },
  knob: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#ffffff' },
  taps: { flexDirection: 'row', gap: 12 },
  tap: { flex: 1, alignItems: 'center', gap: 14, paddingTop: 22, paddingBottom: 16, paddingHorizontal: 8, borderRadius: Corners.card, borderCurve: 'continuous' },
  tapPicture: { height: 40, justifyContent: 'center' },
  tapTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  add: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 },
  addText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
