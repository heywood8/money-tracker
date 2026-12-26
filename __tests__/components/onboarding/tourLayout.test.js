import {
  PLAN_FIXED_STEPS, PLAN_LEAST, PLAN_MOST, PLAN_START, PLAN_STEPS, SMALL_MARK, aheadLayout, bankLayout, coinRadius,
  helloLayout, keyHeightIn, keypadPanel, perchedOn, planLayout, setupPanel, splashSpot, tourLayout,
} from '../../../app/components/onboarding/tourLayout';
import { TODAY } from '../../../app/components/onboarding/monthCurve';
import { MARK_SIZE } from '../../../app/components/startup/ColdStartScreen';

/**
 * The pages do not scroll, so what does not fit is out of reach. Every page is laid out
 * here for the screens Penny runs on, from a small old phone to a tablet, with and
 * without the button bar, and in the largest type the tour follows.
 */
const SCREENS = [
  { name: 'a small phone', width: 360, height: 640, top: 24, bottom: 0 },
  { name: 'a small phone with buttons', width: 360, height: 640, top: 24, bottom: 48 },
  { name: 'a narrow phone', width: 320, height: 640, top: 24, bottom: 24 },
  { name: 'a common phone', width: 360, height: 800, top: 28, bottom: 24 },
  { name: 'a Pixel 7', width: 412, height: 915, top: 38, bottom: 24 },
  { name: 'a tall phone', width: 384, height: 1024, top: 44, bottom: 48 },
  { name: 'a tablet', width: 800, height: 1280, top: 24, bottom: 48 },
];
const CASES = SCREENS.flatMap((screen) => [1, 1.2].map((fontScale) => [
  `${screen.name}${fontScale > 1 ? ', large type' : ''}`, { ...screen, fontScale },
]));

const bottomOf = ({ top, height }) => top + height;
const rightOf = ({ left, width }) => left + width;
/** The coin of a spot as a box; the ponytail reaches a little further. */
const coinOf = ({ x, y, size }) => {
  const radius = coinRadius(size);
  return { left: x - radius, top: y - radius, width: 2 * radius, height: 2 * radius };
};

describe.each(CASES)('the tour on %s', (_, screen) => {
  const layout = tourLayout(screen);
  const { bar, text, stage, footer } = layout;

  it('stacks the bar, the words, the stage and the footer between the system bars', () => {
    expect(bar.top).toBe(screen.top);
    expect(text.top).toBeGreaterThanOrEqual(bottomOf(bar));
    expect(stage.top).toBeGreaterThan(bottomOf(text));
    expect(footer.top).toBeGreaterThan(bottomOf(stage));
    expect(bottomOf(footer)).toBeLessThanOrEqual(screen.height - screen.bottom);
    expect(stage.left).toBeGreaterThanOrEqual(16);
    expect(rightOf(stage)).toBeLessThanOrEqual(screen.width - 16);
  });

  it('has room for the keypad, the amount and the categories of the first record', () => {
    const panel = keypadPanel(layout);
    const chips = panel.chipRows * panel.chipHeight + (panel.chipRows - 1) * panel.keyGap;
    const room = stage.height - 2 * panel.padding - panel.amountHeight - chips - 2 * panel.gap - 2;
    const key = keyHeightIn(room, panel.keyGap);

    expect(key).toBeGreaterThanOrEqual(36);
    expect(4 * key + 3 * panel.keyGap).toBeLessThanOrEqual(room);
  });

  it('has room for the balances and the keypad under them', () => {
    const panel = setupPanel(layout);
    const used = 2 * panel.padding + panel.headerHeight + 2 * panel.gap + panel.boxHeight
      + 4 * panel.keyHeight + 3 * panel.keyGap + 2;

    expect(panel.keyHeight).toBeGreaterThanOrEqual(36);
    expect(used).toBeLessThanOrEqual(stage.height);
  });

  it('keeps the day\'s records on the stage, with her on them and under the notification', () => {
    const { card, ledger, headerHeight, rowHeight, rowCount } = bankLayout(layout);
    const penny = coinOf(perchedOn(ledger));

    expect(card.top).toBe(stage.top);
    expect(rowCount).toBeGreaterThanOrEqual(2);
    expect(headerHeight + rowCount * rowHeight).toBeLessThanOrEqual(ledger.height);
    expect(bottomOf(ledger)).toBeLessThanOrEqual(bottomOf(stage) + 1);
    expect(penny.top).toBeGreaterThan(bottomOf(card));
    expect(bottomOf(penny)).toBeCloseTo(ledger.top, 5);
  });

  it.each([28, 31])('keeps her inside the panel on every day of a month of %s', (days) => {
    const { header, chart, axis, track, dayWidth, radius, spot } = aheadLayout(layout, days);

    expect(bottomOf(axis)).toBeLessThanOrEqual(stage.height);
    expect(chart.height).toBeGreaterThan(80);
    expect((days - 1) * dayWidth).toBeCloseTo(chart.width, 5);
    // She stands on today, where the page's own spot for her is.
    expect(spot.x).toBeCloseTo(stage.left + chart.left + (TODAY - 1) * dayWidth, 5);
    for (let day = 1; day <= days; day += 1) {
      const x = chart.left + (day - 1) * dayWidth;
      const y = chart.top + track[Math.round((day - 1) * dayWidth)];
      expect(x - radius).toBeGreaterThan(0);
      expect(x + radius).toBeLessThan(stage.width);
      expect(y - radius).toBeGreaterThan(header.top);
    }
  });

  it('keeps her on the bar of the plan wherever its limit is set', () => {
    const { header, bar: money, legend, stepWidth, radius, spot } = planLayout(layout);
    const placeOf = (limit) => money.left + (PLAN_FIXED_STEPS + limit) * stepWidth;

    expect(PLAN_STEPS * stepWidth).toBeCloseTo(money.width, 5);
    expect(spot.x).toBeCloseTo(stage.left + placeOf(PLAN_START), 5);
    expect(spot.y + radius).toBeCloseTo(stage.top + money.top, 5);
    expect(placeOf(PLAN_LEAST) - radius).toBeGreaterThan(0);
    expect(placeOf(PLAN_MOST) + radius).toBeLessThan(stage.width);
    expect(money.top - 2 * radius).toBeGreaterThanOrEqual(bottomOf(header));
    expect(legend.top).toBeGreaterThan(bottomOf(money));
    expect(legend.top + 4 * legend.rowHeight).toBeLessThanOrEqual(stage.height);
    expect(legend.rowHeight).toBeGreaterThanOrEqual(24);
  });

  it('gives her the room over the greeting', () => {
    const { words, penny } = helloLayout(layout, screen.fontScale);
    const coin = coinOf(penny);

    expect(bottomOf(words)).toBeLessThan(footer.top);
    expect(coin.top).toBeGreaterThan(bottomOf(bar));
    expect(bottomOf(coin)).toBeLessThan(words.top);
    expect(penny.size).toBeGreaterThanOrEqual(SMALL_MARK);
  });
});

describe('the tour in half of a split screen', () => {
  // There is no room for its scenes there. The way on is what has to be left.
  const layout = tourLayout({ width: 412, height: 420, top: 0, bottom: 24, fontScale: 1.2 });

  it('keeps the button on the screen', () => {
    expect(layout.footer.top).toBeGreaterThan(bottomOf(layout.bar));
    expect(bottomOf(layout.footer)).toBeLessThanOrEqual(420 - 24);
  });

  it('draws nothing of a size below zero', () => {
    const sizes = [
      layout.stage.height,
      setupPanel(layout).keyHeight,
      setupPanel(layout).boxHeight,
      bankLayout(layout).ledger.height,
      aheadLayout(layout, 31).chart.height,
      planLayout(layout).legend.rowHeight,
      helloLayout(layout, 1.2).penny.size,
    ];

    sizes.forEach((size) => expect(size).toBeGreaterThanOrEqual(0));
  });
});

describe('perchedOn', () => {
  it('sits her on the edge of the panel, inside its right corner', () => {
    const coin = coinOf(perchedOn({ left: 24, top: 300, width: 312 }));

    expect(bottomOf(coin)).toBeCloseTo(300, 5);
    expect(rightOf(coin)).toBeLessThan(24 + 312);
  });
});

describe('splashSpot', () => {
  it('is where the cold start draws her: the mark in the middle of the window', () => {
    const { x, y, size } = splashSpot({ width: 412, height: 915 });

    expect(size).toBe(MARK_SIZE);
    // The coin itself is a little under the middle: the ponytail is over it.
    expect(x).toBeCloseTo(412 / 2, 5);
    expect(y).toBeGreaterThan(915 / 2);
    expect(y - 915 / 2).toBeLessThan(MARK_SIZE / 50);
  });
});
