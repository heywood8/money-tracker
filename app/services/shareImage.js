import { makeImageFromView } from '@shopify/react-native-skia';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

/**
 * Photograph a view and hand the picture to the system's share sheet.
 *
 * The view has to be a native one (`collapsable={false}`) and laid out already.
 * Resolves when the share sheet is closed, whether or not anything was sent:
 * Android does not say.
 *
 * @param {{ current: Object }} viewRef
 * @param {string} name - file name without the extension; it reaches the receiver
 */
export const shareViewAsImage = async (viewRef, name) => {
  const image = await makeImageFromView(viewRef);
  if (!image) throw new Error('The view could not be drawn into an image');
  // The cache, so that the system clears it; the same name replaces the last one.
  const uri = `${FileSystem.cacheDirectory}${name}.png`;
  await FileSystem.writeAsStringAsync(uri, image.encodeToBase64(), {
    encoding: FileSystem.EncodingType.Base64,
  });
  await Sharing.shareAsync(uri, { mimeType: 'image/png' });
};
