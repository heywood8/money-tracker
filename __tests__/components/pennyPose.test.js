/**
 * Tests for `pennyPose` — where Penny's layers pivot, and the window the mark is
 * drawn through.
 *
 * The window is the contract with `assets/splash-icon.png`: the native splash
 * and the cold-start screen are the same picture only while both draw Penny
 * through it, and only while she fits the circle Android 12+ masks the splash
 * icon to. These are the numbers that stop being true silently.
 */

import {
  CROUCH_SCALE,
  HOP_LIFT,
  IDLE_BOB,
  LAND_SCALE,
  MARK_VIEWBOX,
  STRETCH_SCALE,
  TAIL_DRAG,
  TAIL_SPRING,
  TAIL_SWAY,
  groundOrigin,
  squashWidth,
  tailOrigin,
  toMarkDp,
} from '../../app/components/startup/pennyPose';
import {
  COIN_CENTER,
  COIN_RADIUS,
  COIN_REACH,
  PONYTAIL_D,
  PONYTAIL_PIVOT,
} from '../../app/components/PennyFace';
import { COLD_START } from '../../app/styles/designTokens';

const MARK_SIZE = 200;

describe('toMarkDp', () => {
  it('maps the corners of the window to the corners of the mark', () => {
    expect(toMarkDp({ x: MARK_VIEWBOX.x, y: MARK_VIEWBOX.y }, 200)).toEqual([0, 0]);
    const far = MARK_VIEWBOX.x + MARK_VIEWBOX.size;
    expect(toMarkDp({ x: far, y: MARK_VIEWBOX.y + MARK_VIEWBOX.size }, 200)).toEqual([200, 200]);
  });

  it('scales with the size of the mark', () => {
    const [x] = toMarkDp({ x: 256, y: 265 }, 100);
    const [doubled] = toMarkDp({ x: 256, y: 265 }, 200);

    expect(doubled).toBeCloseTo(x * 2, 10);
  });
});

describe('pivots', () => {
  // React Native's processTransformOrigin throws (dev) or drops the value
  // (release, falling back to the centre) unless it has exactly x, y and z.
  it.each([['ground', groundOrigin], ['tail', tailOrigin]])(
    'gives the %s origin as exactly three values',
    (name, origin) => {
      expect(origin(MARK_SIZE)).toHaveLength(3);
      expect(origin(MARK_SIZE)[2]).toBe(0);
    },
  );

  it('squashes about the lowest point of the coin, on its vertical axis', () => {
    const [x, y] = groundOrigin(MARK_SIZE);

    expect(x).toBeCloseTo(((COIN_CENTER.x - MARK_VIEWBOX.x) / MARK_VIEWBOX.size) * MARK_SIZE, 10);
    expect(y).toBeCloseTo(
      ((COIN_CENTER.y + COIN_REACH - MARK_VIEWBOX.y) / MARK_VIEWBOX.size) * MARK_SIZE,
      10,
    );
    // Below the middle of the mark, and still inside it.
    expect(y).toBeGreaterThan(MARK_SIZE / 2);
    expect(y).toBeLessThan(MARK_SIZE);
  });

  it('swings the ponytail from the rim of the coin, upper right of centre', () => {
    const [x, y] = tailOrigin(MARK_SIZE);

    expect(x).toBeGreaterThan(MARK_SIZE / 2);
    expect(y).toBeLessThan(MARK_SIZE / 2);

    // The pivot is where the tail is tied on: on the coin's own rim, not
    // floating off it, or the tail comes away from the coin when it swings.
    const fromCentre = Math.hypot(PONYTAIL_PIVOT.x - COIN_CENTER.x, PONYTAIL_PIVOT.y - COIN_CENTER.y);
    expect(Math.abs(fromCentre - COIN_RADIUS)).toBeLessThan(5);
  });
});

describe('squashWidth', () => {
  it('is the identity at rest', () => {
    expect(squashWidth(1)).toBe(1);
  });

  it('widens as she squashes and narrows as she stretches', () => {
    expect(squashWidth(CROUCH_SCALE)).toBeGreaterThan(1);
    expect(squashWidth(LAND_SCALE)).toBeGreaterThan(1);
    expect(squashWidth(STRETCH_SCALE)).toBeLessThan(1);
  });

  it('gives back half of what the height loses', () => {
    expect(squashWidth(0.9)).toBeCloseTo(1.05, 10);
  });
});

describe('poses', () => {
  it('hops up, and the landing squash is deeper than the crouch', () => {
    expect(HOP_LIFT).toBeLessThan(0);
    expect(CROUCH_SCALE).toBeLessThan(1);
    expect(LAND_SCALE).toBeLessThan(CROUCH_SCALE);
    expect(STRETCH_SCALE).toBeGreaterThan(1);
  });

  it('lets the ponytail trail on the way up and sway less than that at idle', () => {
    expect(TAIL_DRAG).toBeGreaterThan(0);
    expect(TAIL_SWAY).toBeGreaterThan(0);
    expect(TAIL_SWAY).toBeLessThan(TAIL_DRAG);
  });

  it('bobs a few dp, up', () => {
    expect(IDLE_BOB).toBeLessThan(0);
    expect(IDLE_BOB).toBeGreaterThan(HOP_LIFT);
  });

  it('settles the tail with an under-damped spring: a little overshoot, then rest', () => {
    const { mass, stiffness, damping } = TAIL_SPRING;
    const dampingRatio = damping / (2 * Math.sqrt(stiffness * mass));

    expect(dampingRatio).toBeGreaterThan(0.2);
    expect(dampingRatio).toBeLessThan(1);
  });

  it('has the tail at rest, to within half a degree, by the time the idle starts', () => {
    // An under-damped spring released from TAIL_DRAG rings inside the envelope
    // drag * e^(-zeta * omega * t) / sqrt(1 - zeta^2).
    const { mass, stiffness, damping } = TAIL_SPRING;
    const omega = Math.sqrt(stiffness / mass);
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    const t = COLD_START.tailSettle / 1000;
    const envelope = (TAIL_DRAG * Math.exp(-zeta * omega * t)) / Math.sqrt(1 - zeta * zeta);

    expect(envelope).toBeLessThan(0.5);
  });
});

describe('the mark fits the circle Android 12+ masks the splash icon to', () => {
  // The icon is drawn in a 288 dp canvas and masked to a circle two thirds as
  // wide, so on a 200 dp image anything past 96 dp from its centre is cut off.
  const MASK_RADIUS = 96 / 200;

  // Points along the ponytail's two cubic curves, stroke included.
  const bezier = (p0, p1, p2, p3, t) => {
    const u = 1 - t;
    return [0, 1].map((axis) => (
      u * u * u * p0[axis] + 3 * u * u * t * p1[axis] + 3 * u * t * t * p2[axis] + t * t * t * p3[axis]
    ));
  };
  const ponytailPoints = () => {
    const [m, c1, c2] = PONYTAIL_D.split('C').map((part) => part.replace('M', '').replace('Z', '').trim());
    const nums = (text) => text.split(/\s+/).map(Number);
    const start = nums(m);
    const first = nums(c1);
    const second = nums(c2);
    const points = [];
    for (let i = 0; i <= 40; i += 1) {
      const t = i / 40;
      points.push(bezier(start, first.slice(0, 2), first.slice(2, 4), first.slice(4, 6), t));
      points.push(bezier(first.slice(4, 6), second.slice(0, 2), second.slice(2, 4), second.slice(4, 6), t));
    }
    return points;
  };

  const centre = {
    x: MARK_VIEWBOX.x + MARK_VIEWBOX.size / 2,
    y: MARK_VIEWBOX.y + MARK_VIEWBOX.size / 2,
  };
  const reach = (x, y) => Math.hypot(x - centre.x, y - centre.y);

  it('keeps the ponytail inside, with its outline', () => {
    const STROKE_HALF = 4;
    const furthest = Math.max(...ponytailPoints().map(([x, y]) => reach(x, y) + STROKE_HALF));

    expect(furthest).toBeLessThan(MASK_RADIUS * MARK_VIEWBOX.size);
  });

  it('keeps the whole coin inside, with its outline', () => {
    const furthest = reach(COIN_CENTER.x, COIN_CENTER.y) + COIN_REACH;

    expect(furthest).toBeLessThan(MASK_RADIUS * MARK_VIEWBOX.size);
  });
});
