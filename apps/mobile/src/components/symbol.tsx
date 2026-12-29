import { SymbolView as Symbol, type SymbolViewProps } from 'expo-symbols';

/** Hidden from VoiceOver, which would otherwise read an icon's name aloud: "shopping cart, Food". */
export function SymbolView(props: SymbolViewProps) {
  return <Symbol accessibilityElementsHidden {...props} />;
}
