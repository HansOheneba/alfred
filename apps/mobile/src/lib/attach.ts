import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';

import PdfPage from '../../modules/pdf-page';
import { deleteQuietly } from '@/lib/thread-cache';

export type AttachFrom = 'camera' | 'photos' | 'files';

/** As on the web. */
const MAX_SIDE = 1800;
const QUALITY = 0.88;

const NOT_OPENED: Record<AttachFrom, [string, string]> = {
  camera: ['The camera didn’t open', 'Choose a photo you already have instead.'],
  photos: ['That photo didn’t open', 'Try another one.'],
  files: ['That file didn’t open', 'Alfred reads pictures and PDFs. Try another one.'],
};

async function shrink(uri: string): Promise<string> {
  const image = await ImageManipulator.manipulate(uri, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE }).renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY })).uri;
}

async function fromCamera(): Promise<string | null> {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) {
    Alert.alert('Alfred can’t use the camera', 'Allow the camera for Alfred in Settings, or choose a photo you already have.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => void Linking.openSettings() },
    ]);
    return null;
  }
  const taken = await ImagePicker.launchCameraAsync();
  return taken.canceled ? null : shrink(taken.assets[0].uri);
}

/** The iOS photo picker hands over only what's picked, so it needs no permission. */
async function fromPhotos(): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
  return picked.canceled ? null : shrink(picked.assets[0].uri);
}

const onlyFirstPage = (pages: number) =>
  new Promise<boolean>((answer) =>
    Alert.alert(`This PDF has ${pages} pages`, 'Alfred reads the first one.', [
      { text: 'Cancel', style: 'cancel', onPress: () => answer(false) },
      { text: 'Send page 1', onPress: () => answer(true) },
    ]),
  );

async function fromFiles(): Promise<string | null> {
  const { result: file } = await File.pickFileAsync({ mimeTypes: ['image/*', 'application/pdf'] });
  if (!file) return null;
  if (file.extension.toLowerCase() !== '.pdf') return shrink(file.uri);
  if (!PdfPage) throw new Error('This build can’t read PDFs.');
  const page = await PdfPage.firstPage(file.uri);
  if (page.locked) {
    Alert.alert('This PDF has a password', 'Send Alfred a screenshot of it instead.');
    return null;
  }
  const send = page.pages === 1 || (await onlyFirstPage(page.pages));
  const uri = send ? await shrink(page.uri) : null;
  deleteQuietly(new File(page.uri));
  return uri;
}

const PICK = { camera: fromCamera, photos: fromPhotos, files: fromFiles };

/** The picture's uri, or null when they cancel or it doesn't open. */
export async function attach(from: AttachFrom): Promise<string | null> {
  try {
    return await PICK[from]();
  } catch {
    Alert.alert(...NOT_OPENED[from]);
    return null;
  }
}
