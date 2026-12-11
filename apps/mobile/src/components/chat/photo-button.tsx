import { MenuView } from '@expo/ui/community/menu';
import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { takePhoto } from '@/lib/photo';
import { usePalette } from '@/lib/use-palette';

/** The + in the message box: a receipt or screenshot for Alfred to read, from the camera or the library. */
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
      <View accessible accessibilityRole="button" accessibilityLabel="Add a photo" style={[styles.button, styles.circle, { backgroundColor: palette.surface2, opacity: locked ? 0.45 : 1 }]}>
        <SymbolView name="plus" size={18} weight="medium" tintColor={palette.ink} />
      </View>
    </MenuView>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44 },
  circle: { borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
