import { makeImageFromView } from '@shopify/react-native-skia';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { shareViewAsImage } from '../../app/services/shareImage';

jest.mock('@shopify/react-native-skia', () => ({ makeImageFromView: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  writeAsStringAsync: jest.fn(async () => {}),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));

describe('shareViewAsImage', () => {
  beforeEach(() => jest.clearAllMocks());

  it('writes the picture to the cache and shares that file', async () => {
    const ref = { current: {} };
    makeImageFromView.mockResolvedValue({ encodeToBase64: () => 'PNG' });
    await shareViewAsImage(ref, 'penny-2025');
    expect(makeImageFromView).toHaveBeenCalledWith(ref);
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith('file:///cache/penny-2025.png', 'PNG', { encoding: 'base64' });
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/penny-2025.png', { mimeType: 'image/png' });
  });

  it('fails rather than share nothing', async () => {
    makeImageFromView.mockResolvedValue(null);
    await expect(shareViewAsImage({ current: {} }, 'x')).rejects.toThrow();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });
});
