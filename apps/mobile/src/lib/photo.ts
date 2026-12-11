import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';

/** The longest side a photo is sent at, and its JPEG quality, as on the web. */
const MAX_SIDE = 1800;
const QUALITY = 0.88;

async function shrink(uri: string): Promise<string> {
  const image = await ImageManipulator.manipulate(uri, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY })).uri;
}

/** Opens the camera or the photo library, and gives back a photo small enough to send. Null when they change their mind. */
export async function takePhoto(from: 'camera' | 'library'): Promise<string | null> {
  try {
    if (from === 'camera') {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync();
      if (!granted) {
        Alert.alert('Alfred can’t use the camera', 'Allow the camera for Alfred in Settings, or choose a photo you already have.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ]);
        return null;
      }
    }
    // iOS shows the library itself and hands over only what's picked, so that needs no permission.
    const picked = from === 'camera' ? await ImagePicker.launchCameraAsync() : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
    return picked.canceled ? null : await shrink(picked.assets[0].uri);
  } catch {
    Alert.alert(from === 'camera' ? 'The camera didn’t open' : 'That photo didn’t open', from === 'camera' ? 'Choose a photo you already have instead.' : 'Try another one.');
    return null;
  }
}
