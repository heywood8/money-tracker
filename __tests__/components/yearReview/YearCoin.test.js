import React from 'react';
import { render } from '@testing-library/react-native';
import YearCoin from '../../../app/components/yearReview/YearCoin';
import { COIN_METALS } from '../../../app/components/yearReview/palette';

const NOVEMBER_ON = Array.from({ length: 12 }, (_, month) => month >= 10);

describe('YearCoin', () => {
  const rims = async (metal) => {
    const { container } = await render(
      <YearCoin year={2026} activeMonths={NOVEMBER_ON} metal={metal} icon="cash" size={100} />,
    );
    const [rim, face] = container.queryAll(({ type }) => type === 'Circle').map(({ props }) => props);
    return { rim, face };
  };

  it.each(['gold', 'silver', 'copper'])('is struck in %s with a full rim', async (metal) => {
    const { rim } = await rims(metal);

    expect(rim).toMatchObject({ fill: COIN_METALS[metal].rim, strokeWidth: 8 });
    expect(rim.strokeDasharray).toBeUndefined();
  });

  it.each(['blank', 'started'])('is an outline to be filled while it is %s', async (metal) => {
    const { rim, face } = await rims(metal);

    expect(rim.strokeDasharray).toBeTruthy();
    expect(face.stroke).toBe(COIN_METALS[metal].ink);
  });
});
