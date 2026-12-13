import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import SearchBacking, { SEARCH_BACKING_FADE_HEIGHT } from '../../../app/components/search/SearchBacking';

describe('SearchBacking', () => {
  it('fills its host with the opaque background colour and takes touches', async () => {
    const { getByTestId } = await render(<SearchBacking color="#111111" scrolledUnder={{ value: 0 }} />);

    const band = getByTestId('search-backing');
    expect(StyleSheet.flatten(band.props.style)).toMatchObject({
      backgroundColor: '#111111',
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    });
    expect(band.props.pointerEvents).toBeUndefined();
  });

  it('hangs a see-through fade under the band, from the background to nothing', async () => {
    const { getByTestId } = await render(<SearchBacking color="#f8f8f8" scrolledUnder={{ value: 1 }} />);

    const fade = getByTestId('search-backing-fade');
    expect(fade.props.pointerEvents).toBe('none');
    expect(StyleSheet.flatten(fade.props.style)).toMatchObject({
      position: 'absolute',
      top: '100%',
      height: SEARCH_BACKING_FADE_HEIGHT,
    });

    const steps = fade.children.map((step) => StyleSheet.flatten(step.props.style).backgroundColor);
    expect(steps[0]).toBe('#f8f8f8ff');
    expect(steps[steps.length - 1]).toBe('#f8f8f800');
  });
});
