import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop, Text } from 'react-native-svg';

import type { BadgeId } from '@/components/art/layout';
import { usePalette } from '@/lib/use-palette';

const MEDALS = {
  first_week: { name: 'First Week', count: '3', unit: 'DAYS', rim: ['#f3eaff', '#8e63e6', '#e2d0ff'], face: ['#8a5cf0', '#4a1fa0'] },
  checkins_7: { name: '7 Check-ins', count: '7', unit: 'TIMES', rim: ['#e3fbff', '#2aa7c4', '#c2f3ff'], face: ['#2cc3df', '#0b5e86'] },
  streak_4: { name: '4 Weeks in a Row', count: '4', unit: 'WEEKS', rim: ['#fff3cf', '#e08a1e', '#ffe3a1'], face: ['#ffb13b', '#c4490f'] },
} as const;

export function Medal({ badge, state, width = 120 }: { badge: BadgeId; state: 'earned' | 'locked'; width?: number }) {
  const palette = usePalette();
  const id = useId();
  const { name, count, unit, rim, face } = MEDALS[badge];
  const earned = state === 'earned';
  const rimFill = earned ? `url(#${id}rim)` : palette.lineStrong;
  const faceFill = earned ? `url(#${id}face)` : palette.surface2;
  const ink = earned ? palette.heroInk : palette.faint;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${name} badge, ${earned ? 'earned' : 'not earned yet'}`}>
      <Svg width={width} height={(width * 13) / 12} viewBox="0 0 120 130" fill="none">
        <Defs>
          <LinearGradient id={`${id}rim`} x1={16} y1={8} x2={104} y2={122} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={rim[0]} />
            <Stop offset={0.35} stopColor={rim[1]} />
            <Stop offset={0.6} stopColor={rim[2]} />
            <Stop offset={1} stopColor={rim[1]} />
          </LinearGradient>
          <LinearGradient id={`${id}face`} x1={60} y1={18} x2={60} y2={112} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={face[0]} />
            <Stop offset={1} stopColor={face[1]} />
          </LinearGradient>
          <LinearGradient id={`${id}shine`} x1={30} y1={20} x2={70} y2={80} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor="#ffffff" stopOpacity={0.45} />
            <Stop offset={1} stopColor="#ffffff" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d="M60 14L104 39V91L60 116L16 91V39L60 14Z" fill={rimFill} stroke={rimFill} strokeWidth={18} strokeLinejoin="round" />
        <Path d="M60 24L95 44V86L60 106L25 86V44L60 24Z" fill={faceFill} stroke={faceFill} strokeWidth={14} strokeLinejoin="round" />
        {earned ? <Path d="M60 19L99 42V56C78 50 46 58 21 84V42L60 19Z" fill={`url(#${id}shine)`} /> : null}
        <Text x={60} y={72.4} textAnchor="middle" fontSize={46} fontWeight="800" fill={ink}>
          {count}
        </Text>
        <Text x={60} y={89.5} textAnchor="middle" fontSize={11} fontWeight="700" letterSpacing={0.88} fill={ink}>
          {unit}
        </Text>
      </Svg>
    </View>
  );
}
