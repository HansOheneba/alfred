import { Image } from 'expo-image';

export function Alfred({ size }: { size: number }) {
  return <Image source={require('@/assets/images/alfred-large.webp')} style={{ width: size, height: size }} contentFit="contain" accessible={false} accessibilityIgnoresInvertColors />;
}
