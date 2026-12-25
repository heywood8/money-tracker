/**
 * The phone's Material You palette. Its native half (modules/penny-system-colors)
 * cannot run under Jest; it is replaced here by a stub whose getPalette each test
 * sets.
 */

import { readSystemPalette } from '../../app/services/systemPalette';

// Called through, not handed over: the factory runs when the service is imported,
// before this file's own constants exist.
const mockNative = { getPalette: jest.fn() };
jest.mock('../../modules/penny-system-colors', () => ({
  __esModule: true,
  default: { getPalette: (...args) => mockNative.getPalette(...args) },
}));

describe('readSystemPalette', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns the palette the module reads', () => {
    const palette = { accent1: { 600: '#123456' } };
    mockNative.getPalette.mockReturnValue(palette);
    expect(readSystemPalette()).toBe(palette);
  });

  it('is null below Android 12, where the module has no palette', () => {
    mockNative.getPalette.mockReturnValue(null);
    expect(readSystemPalette()).toBeNull();
  });

  it('is null rather than throwing when the read fails', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockNative.getPalette.mockImplementation(() => { throw new Error('ReactContextLost'); });
    expect(readSystemPalette()).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('system palette'), 'ReactContextLost');
    warn.mockRestore();
  });

  it('ignores a value that is not a palette', () => {
    mockNative.getPalette.mockReturnValue('#ffffff');
    expect(readSystemPalette()).toBeNull();
  });
});
