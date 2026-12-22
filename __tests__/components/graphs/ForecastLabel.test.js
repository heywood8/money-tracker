/**
 * Where the balance chart writes "forecast" beside its dashed line.
 */
import { placeForecastLabel } from '../../../app/components/graphs/ForecastLabel';

const BOUNDS = { left: 0, right: 300, top: 0, bottom: 200 };
const SIZE = { width: 50, height: 14 };
const line = (...points) => points.map(([x, y]) => ({ x, y }));
const FORECAST = line([200, 100], [300, 120]);

describe('placeForecastLabel', () => {
  it('sits above the right end of the dashed line when that is free', () => {
    // Over x 250..300 the line runs from y 110 down to 120.
    expect(placeForecastLabel(FORECAST, [], SIZE, BOUNDS)).toEqual({ x: 250, y: 91 });
  });

  it('goes below when another line runs right above', () => {
    const above = line([0, 82], [300, 95]);
    expect(placeForecastLabel(FORECAST, [above], SIZE, BOUNDS)).toEqual({ x: 250, y: 125 });
  });

  it('moves along the line before giving up on a side', () => {
    const crossingAtTheEnd = line([280, 0], [290, 200]);
    expect(placeForecastLabel(FORECAST, [crossingAtTheEnd], SIZE, BOUNDS).x).toBe(225);
  });

  it('is left out when the dashes are shorter than the word', () => {
    expect(placeForecastLabel(line([270, 100], [300, 105]), [], SIZE, BOUNDS)).toBeNull();
  });

  it('is left out rather than drawn across a line', () => {
    const above = line([0, 82], [300, 95]);
    const below = line([0, 125], [300, 130]);
    expect(placeForecastLabel(FORECAST, [above, below], SIZE, BOUNDS)).toBeNull();
  });

  it('stays inside the plot', () => {
    expect(placeForecastLabel(line([200, 8], [300, 8]), [], SIZE, BOUNDS)).toEqual({ x: 250, y: 13 });
  });

  it('ignores gaps in the data, and has no place with no forecast', () => {
    const gappy = [{ x: 0, y: null }, ...FORECAST];
    expect(placeForecastLabel(gappy, [[{ x: 260, y: undefined }]], SIZE, BOUNDS).x).toBe(250);
    expect(placeForecastLabel(undefined, [], SIZE, BOUNDS)).toBeNull();
  });
});
