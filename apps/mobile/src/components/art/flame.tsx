import { useId } from 'react';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

/** The outside edge, in a 100 by 118 box. */
export const FLAME = 'M52 4C56 27 86 41 86 75C86 99 69 114 50 114C31 114 14 99 14 75C14 58 25 48 31 35C35 45 39 50 45 53C41 35 43 16 52 4Z';

export function Flame({ width = 100 }: { width?: number }) {
  const id = useId();
  return (
    <Svg width={width} height={width * 1.18} viewBox="0 0 100 118" fill="none" accessibilityElementsHidden>
      <Defs>
        <LinearGradient id={`${id}outer`} x1={50} y1={4} x2={50} y2={114} gradientUnits="userSpaceOnUse">
          <Stop offset={0} stopColor="#ffc145" />
          <Stop offset={0.45} stopColor="#ff7a3d" />
          <Stop offset={1} stopColor="#e5397f" />
        </LinearGradient>
        <LinearGradient id={`${id}shine`} x1={20} y1={40} x2={40} y2={110} gradientUnits="userSpaceOnUse">
          <Stop offset={0} stopColor="#ffffff" stopOpacity={0.55} />
          <Stop offset={1} stopColor="#ffffff" stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id={`${id}inner`} x1={50} y1={58} x2={50} y2={112} gradientUnits="userSpaceOnUse">
          <Stop offset={0} stopColor="#fff6d0" />
          <Stop offset={1} stopColor="#ffc24b" />
        </LinearGradient>
      </Defs>
      <Path fill={`url(#${id}outer)`} d={FLAME} />
      <Path fill={`url(#${id}shine)`} d="M31 41C27 51 19 59 19 75C19 88 24 98 32 104C26 96 24 86 25 76C26 63 33 54 34 47C33 45 32 43 31 41Z" />
      <Path fill={`url(#${id}inner)`} d="M51 58C54 71 69 77 69 93C69 105 60 111 50 111C40 111 31 105 31 93C31 83 39 78 43 69C45 74 47 76 50 78C49 71 49 65 51 58Z" />
    </Svg>
  );
}
