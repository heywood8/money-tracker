import {
  CENTER, DIMMED_OPACITY, HOLE_RADIUS, ICON_RADIUS, ICON_THRESHOLD, PICKED_SHIFT, RING_RADIUS,
  buildRing, iconPlace, pairRings, ringAt, sliceGradient, sliceOpacity, sliceShift, tapTarget,
} from '../../app/utils/donutRing';

const slice = (categoryId, amount, order, extra) => ({ categoryId, amount, order, color: '#f00', ...extra });
const keys = (ring) => ring.map(({ key }) => key);
const at = (degrees, radius) => [
  CENTER + radius * Math.cos((degrees * Math.PI) / 180),
  CENTER + radius * Math.sin((degrees * Math.PI) / 180),
];

describe('buildRing', () => {
  it('goes round in the order of the categories, whatever the amounts', () => {
    const october = buildRing([slice('home', 50, 2), slice('food', 30, 0), slice('car', 20, 1)]);
    const november = buildRing([slice('food', 80, 0), slice('car', 15, 1), slice('home', 5, 2)]);

    expect(keys(october)).toEqual(['food', 'car', 'home']);
    expect(keys(november)).toEqual(keys(october));
    expect(october.map(({ share }) => share)).toEqual([0.3, 0.2, 0.5]);
  });

  it('keeps two categories of one slot in the same order', () => {
    expect(keys(buildRing([slice('b', 1, 0), slice('a', 1, 0)]))).toEqual(['a', 'b']);
    expect(keys(buildRing([slice('a', 1, 0), slice('b', 1, 0)]))).toEqual(['a', 'b']);
  });

  it('moves the picked slice out and dims the others', () => {
    const [food, car] = buildRing([slice('food', 1, 0), slice('car', 1, 1)], 'car');

    expect([food.out, food.dim]).toEqual([0, 1]);
    expect([car.out, car.dim]).toEqual([1, 0]);
  });

  it('dims nothing when nothing is picked', () => {
    expect(buildRing([slice('food', 1, 0)])[0]).toMatchObject({ out: 0, dim: 0 });
  });

  it('is empty without figures', () => {
    expect(buildRing([])).toEqual([]);
    expect(buildRing([slice('food', 0, 0)])).toEqual([]);
  });
});

describe('from one ring to the next', () => {
  const before = buildRing([slice('food', 50, 0), slice('car', 50, 1)]);
  const after = buildRing([slice('food', 75, 0), slice('home', 25, 2)]);

  it('starts at the old ring and ends at the new one', () => {
    const pairs = pairRings(before, after);

    expect(ringAt(pairs, 0).map(({ key, sweep }) => [key, sweep])).toEqual([['food', 180], ['car', 180]]);
    expect(ringAt(pairs, 1).map(({ key, sweep }) => [key, sweep])).toEqual([['food', 270], ['home', 90]]);
  });

  it('closes the circle all the way, with no slice over another', () => {
    const middle = ringAt(pairRings(before, after), 0.5);

    expect(keys(middle)).toEqual(['food', 'car', 'home']);
    let end = 0;
    middle.forEach(({ start, sweep }) => {
      expect(start).toBeCloseTo(end, 6);
      end += sweep;
    });
    expect(end).toBeCloseTo(360, 6);
  });

  it('turns back from where it is when the period changes again on the way', () => {
    const halfway = ringAt(pairRings(before, after), 0.5);
    const back = pairRings(halfway, before);

    expect(ringAt(back, 0).map(({ sweep }) => sweep)).toEqual(halfway.map(({ sweep }) => sweep));
    expect(ringAt(back, 1).map(({ key, sweep }) => [key, sweep])).toEqual([['food', 180], ['car', 180]]);
  });

  it('forgets a category that is gone once it has shrunk to nothing', () => {
    const settled = ringAt(pairRings(before, after), 1);

    expect(pairRings(settled, after)).toHaveLength(2);
  });
});

describe('sliceShift and sliceOpacity', () => {
  it('moves a picked slice along its own middle', () => {
    const { x, y } = sliceShift({ start: 0, sweep: 180, out: 1 });

    expect(x).toBeCloseTo(0, 6);
    expect(y).toBeCloseTo(PICKED_SHIFT, 6);
  });

  it('leaves a whole ring where it is', () => {
    expect(sliceShift({ start: 0, sweep: 360, out: 1 })).toEqual({ x: 0, y: 0 });
  });

  it('fades what is not picked', () => {
    expect(sliceOpacity({ dim: 0 })).toBe(1);
    expect(sliceOpacity({ dim: 1 })).toBeCloseTo(DIMMED_OPACITY, 6);
  });
});

describe('iconPlace', () => {
  const [first] = ringAt(pairRings([], buildRing([slice('a', 1, 0), slice('b', 1, 1)])), 1);

  // Skia starts at 3 o'clock and goes clockwise: the first half is the lower one.
  it('puts the icon in the middle of the band, on its slice', () => {
    const { x, y, opacity } = iconPlace(first);

    expect(x).toBeCloseTo(CENTER, 6);
    expect(y).toBeCloseTo(CENTER + ICON_RADIUS, 6);
    expect(opacity).toBe(1);
  });

  it('is shown in full or not at all at rest, and fades on the way', () => {
    const wide = buildRing([slice('a', ICON_THRESHOLD * 100, 0), slice('b', 100 - ICON_THRESHOLD * 100, 1)]);
    const narrow = buildRing([slice('a', ICON_THRESHOLD * 100 - 1, 0), slice('b', 101 - ICON_THRESHOLD * 100, 1)]);
    const opacityAt = (progress) => iconPlace(ringAt(pairRings(wide, narrow), progress)[0]).opacity;

    expect(opacityAt(0)).toBe(1);
    expect(opacityAt(0.5)).toBeCloseTo(0.5, 6);
    expect(opacityAt(1)).toBe(0);
  });

  it('goes out and fades with its slice', () => {
    expect(iconPlace({ ...first, out: 1 }).y).toBeCloseTo(CENTER + ICON_RADIUS + PICKED_SHIFT, 6);
    expect(iconPlace({ ...first, dim: 1 }).opacity).toBeCloseTo(DIMMED_OPACITY, 6);
  });

  it('is hidden while its slice is not drawn', () => {
    expect(iconPlace(undefined).opacity).toBe(0);
  });
});

describe('sliceGradient', () => {
  it('runs from the leading edge to the rim of the middle', () => {
    const { start, end } = sliceGradient({ start: 0, sweep: 180 });

    expect(start.x).toBeCloseTo(CENTER + RING_RADIUS / 2, 6);
    expect(start.y).toBeCloseTo(CENTER, 6);
    expect(end.x).toBeCloseTo(CENTER, 6);
    expect(end.y).toBeCloseTo(CENTER + RING_RADIUS, 6);
  });
});

describe('tapTarget', () => {
  const ring = buildRing([slice('a', 50, 0), slice('b', 25, 1), slice('c', 25, 2)]);

  it.each([[90, 'a'], [225, 'b'], [315, 'c']])('names the slice at %i°', (degrees, key) => {
    expect(tapTarget(ring, ...at(degrees, ICON_RADIUS))).toEqual({ zone: 'slice', key });
  });

  it('takes the hole for the centre', () => {
    expect(tapTarget(ring, CENTER, CENTER).zone).toBe('center');
    expect(tapTarget(ring, ...at(90, HOLE_RADIUS - 1)).zone).toBe('center');
  });

  it('forgives a finger just past the rim, and no more', () => {
    expect(tapTarget(ring, ...at(90, RING_RADIUS + 5)).key).toBe('a');
    expect(tapTarget(ring, 0, 0).zone).toBe('outside');
  });

  it('has nothing to name on an empty ring', () => {
    expect(tapTarget([], ...at(90, ICON_RADIUS))).toEqual({ zone: 'outside', key: null });
  });
});
