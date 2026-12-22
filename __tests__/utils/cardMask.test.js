import {
  cardMaskLast4,
  cardMasksMatch,
  parseCardMasks,
  serializeCardMasks,
} from '../../app/utils/cardMask';

describe('cardMaskLast4', () => {
  it('extracts the trailing four digits regardless of decoration or BIN prefix', () => {
    expect(cardMaskLast4('*4343')).toBe('4343');
    expect(cardMaskLast4('•• 4343')).toBe('4343');
    expect(cardMaskLast4('••4343')).toBe('4343');
    expect(cardMaskLast4('4000***4343')).toBe('4343');
    expect(cardMaskLast4('4000 12** **** 4343')).toBe('4343');
    expect(cardMaskLast4('4343')).toBe('4343');
  });

  it('returns null when fewer than four digits are present', () => {
    expect(cardMaskLast4('***')).toBeNull();
    expect(cardMaskLast4('•• 12')).toBeNull();
    expect(cardMaskLast4('')).toBeNull();
    expect(cardMaskLast4(null)).toBeNull();
    expect(cardMaskLast4(undefined)).toBeNull();
  });
});

describe('cardMasksMatch', () => {
  it('matches masks that share their last four digits despite formatting', () => {
    // The exact scenario behind the empty-account bug: a notification's short
    // mask vs. a full mask a user typed into the account editor.
    expect(cardMasksMatch('*4343', '4000***4343')).toBe(true);
    expect(cardMasksMatch('•• 4343', '4343')).toBe(true);
    expect(cardMasksMatch('4000***4343', '*4343')).toBe(true);
  });

  it('does not match different cards', () => {
    expect(cardMasksMatch('*4343', '*1234')).toBe(false);
    expect(cardMasksMatch('4000***4343', '4000***1234')).toBe(false);
  });

  it('never matches when either side lacks a comparable last-4', () => {
    expect(cardMasksMatch('*4343', null)).toBe(false);
    expect(cardMasksMatch(null, '*4343')).toBe(false);
    expect(cardMasksMatch('12', '12')).toBe(false);
  });
});

describe('parseCardMasks', () => {
  it('splits a delimiter-joined list, trimming blanks', () => {
    expect(parseCardMasks('*4343|4000***1234')).toEqual(['*4343', '4000***1234']);
    expect(parseCardMasks(' *4343 | *1234 ')).toEqual(['*4343', '*1234']);
  });

  it('treats a legacy single mask as a one-element list', () => {
    expect(parseCardMasks('4000***4242')).toEqual(['4000***4242']);
  });

  it('returns an empty list for null/empty', () => {
    expect(parseCardMasks(null)).toEqual([]);
    expect(parseCardMasks('')).toEqual([]);
    expect(parseCardMasks('||')).toEqual([]);
  });
});

describe('serializeCardMasks', () => {
  it('joins masks with the delimiter', () => {
    expect(serializeCardMasks(['*4343', '4000***1234'])).toBe('*4343|4000***1234');
  });

  it('drops blanks and de-duplicates by last-4', () => {
    expect(serializeCardMasks(['*4343', '  ', '4000***4343', '*1234'])).toBe('*4343|*1234');
  });

  it('strips any stray delimiter from a mask', () => {
    expect(serializeCardMasks(['*4343|garbage'])).toBe('*4343garbage');
  });

  it('returns null for an empty result', () => {
    expect(serializeCardMasks([])).toBeNull();
    expect(serializeCardMasks(['', '   '])).toBeNull();
    expect(serializeCardMasks(null)).toBeNull();
  });

  it('round-trips with parseCardMasks', () => {
    const stored = serializeCardMasks(['*4343', '4000***1234']);
    expect(parseCardMasks(stored)).toEqual(['*4343', '4000***1234']);
  });
});
