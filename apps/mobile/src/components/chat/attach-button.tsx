import { MenuView } from '@expo/ui/community/menu';
import { StyleSheet, View } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { attach, type AttachFrom } from '@/lib/attach';
import { usePalette } from '@/lib/use-palette';

const CHOICES = [
  { id: 'camera', title: 'Camera', image: 'camera' },
  { id: 'photos', title: 'Photos', image: 'photo.on.rectangle' },
  { id: 'files', title: 'Files', image: 'folder' },
] as const satisfies readonly { id: AttachFrom; title: string; image: string }[];

export function AttachButton({ locked, onPhoto }: { locked: boolean; onPhoto: (uri: string) => void }) {
  const palette = usePalette();
  const pick = async (from: AttachFrom) => {
    const uri = await attach(from);
    if (uri) onPhoto(uri);
  };
  return (
    <MenuView
      actions={CHOICES.map((choice) => ({ ...choice, attributes: { disabled: locked } }))}
      onPressAction={({ nativeEvent }) => void pick(nativeEvent.event as AttachFrom)}
      style={styles.button}>
      <View accessible accessibilityRole="button" accessibilityLabel="Add a photo or file" style={[styles.button, styles.icon, { opacity: locked ? 0.45 : 1 }]}>
        <SymbolView name="plus" size={20} weight="medium" tintColor={palette.ink} />
      </View>
    </MenuView>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44 },
  icon: { alignItems: 'center', justifyContent: 'center' },
});
