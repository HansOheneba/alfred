import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

import { centred, type BadgeId } from '@/components/art/layout';

type Look = { rings: readonly [number, number, number]; opacity: readonly [number, number, number]; glow: number; color: string; strength: number };

const BADGE = { rings: [300, 420, 560], opacity: [0.22, 0.14, 0.08], glow: 560, strength: 0.5 } as const;
const LOOKS: Record<'welcome' | 'milestones' | BadgeId, Look> = {
  welcome: { rings: [356, 500, 660], opacity: [0.22, 0.13, 0.07], glow: 440, color: '#c7a8ff', strength: 0.6 },
  milestones: { rings: [250, 350, 470], opacity: [0.22, 0.14, 0.08], glow: 460, color: '#ff8a4d', strength: 0.55 },
  first_week: { ...BADGE, color: '#c7a8ff' },
  checkins_7: { ...BADGE, color: '#4fe0f5' },
  streak_4: { ...BADGE, color: '#ff8a4d' },
};

export function GlowRings({ look, size }: { look: keyof typeof LOOKS; size?: number }) {
  const id = useId();
  const { rings, opacity, glow, color, strength } = LOOKS[look];
  const whole = rings[2];
  const middle = whole / 2;
  return (
    <View pointerEvents="none" accessibilityElementsHidden style={centred(size ?? whole)}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${whole} ${whole}`} fill="none">
        <Defs>
          <RadialGradient id={id} cx={middle} cy={middle} r={glow / 2} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={color} stopOpacity={strength} />
            <Stop offset={1} stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={middle} cy={middle} r={glow / 2} fill={`url(#${id})`} />
        {rings.map((ring, index) => (
          <Circle key={ring} cx={middle} cy={middle} r={ring / 2 - 0.5} stroke="#ffffff" strokeOpacity={opacity[index]} />
        ))}
      </Svg>
    </View>
  );
}
