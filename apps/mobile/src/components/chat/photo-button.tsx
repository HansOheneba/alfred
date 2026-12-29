import { MenuView } from '@expo/ui/community/menu';
import { StyleSheet, View } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { takePhoto } from '@/lib/photo';
import { usePalette } from '@/lib/use-palette';

export function PhotoButton({ locked, onPhoto }: { locked: boolean; onPhoto: (uri: string) => void }) {
  const palette = usePalette();
  const pick = async (from: string) => {
    const uri = await takePhoto(from === 'camera' ? 'camera' : 'library');
    if (uri) onPhoto(uri);
  };
  return (
    <MenuView
      actions={[
        { id: 'camera', title: 'Take Photo', image: 'camera', attributes: { disabled: locked } },
        { id: 'library', title: 'Choose Photo', image: 'photo.on.rectangle', attributes: { disabled: locked } },
      ]}
      onPressAction={({ nativeEvent }) => void pick(nativeEvent.event)}
      style={styles.button}>
      <View accessible accessibilityRole="button" accessibilityLabel="Add a photo" style={[styles.button, styles.icon, { opacity: locked ? 0.45 : 1 }]}>
        <SymbolView name="photo" size={20} tintColor={palette.muted} />
      </View>
    </MenuView>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44 },
  icon: { alignItems: 'center', justifyContent: 'center' },
});
