import React from 'react';
import { Text } from 'react-native';
import { render, act } from '@testing-library/react-native';
import FacetStripReveal from '../../../app/components/search/FacetStripReveal';
import { __setReduceMotionForTests } from '../../../app/utils/reducedMotion';

describe('FacetStripReveal', () => {
  const strip = <Text testID="strip-body">chips</Text>;
  const makeHeight = (value = 0) => ({ value });
  const settle = () => act(async () => { jest.advanceTimersByTime(400); });

  beforeEach(() => {
    jest.useFakeTimers();
    __setReduceMotionForTests(false);
  });

  afterEach(() => {
    jest.useRealTimers();
    __setReduceMotionForTests(false);
  });

  it('renders nothing and holds no height while search is closed', async () => {
    const height = makeHeight(0);
    const { queryByTestId } = await render(<FacetStripReveal open={false} height={height}>{strip}</FacetStripReveal>);

    expect(queryByTestId('strip-body')).toBeNull();
    expect(height.value).toBe(0);
  });

  it('shows the strip and reports a height the list can follow once open', async () => {
    const height = makeHeight(0);
    const { getByTestId, rerender } = await render(<FacetStripReveal open={false} height={height}>{strip}</FacetStripReveal>);

    await rerender(<FacetStripReveal open height={height}>{strip}</FacetStripReveal>);

    expect(getByTestId('strip-body')).toBeTruthy();
    expect(height.value).toBeGreaterThan(0);
  });

  it('takes the measured height of the strip as its open height', async () => {
    const height = makeHeight(0);
    const { getByTestId, rerender } = await render(<FacetStripReveal open={false} height={height}>{strip}</FacetStripReveal>);
    await rerender(<FacetStripReveal open height={height}>{strip}</FacetStripReveal>);

    await act(async () => {
      getByTestId('strip-body').parent.props.onLayout?.({ nativeEvent: { layout: { height: 52 } } });
    });

    expect(height.value).toBe(52);
  });

  it('keeps the strip mounted while it leaves, then unmounts it', async () => {
    const height = makeHeight(0);
    const { queryByTestId, rerender } = await render(<FacetStripReveal open height={height}>{strip}</FacetStripReveal>);

    await rerender(<FacetStripReveal open={false} height={height}>{strip}</FacetStripReveal>);

    // Heading to zero, still in the tree for the exit to play.
    expect(height.value).toBe(0);
    expect(queryByTestId('strip-body')).toBeTruthy();

    await settle();

    expect(queryByTestId('strip-body')).toBeNull();
  });

  it('brings the strip back when search is reopened during the exit', async () => {
    const height = makeHeight(0);
    const { queryByTestId, rerender } = await render(<FacetStripReveal open height={height}>{strip}</FacetStripReveal>);

    await rerender(<FacetStripReveal open={false} height={height}>{strip}</FacetStripReveal>);
    await rerender(<FacetStripReveal open height={height}>{strip}</FacetStripReveal>);
    await settle();

    expect(queryByTestId('strip-body')).toBeTruthy();
    expect(height.value).toBeGreaterThan(0);
  });

  describe('Reduced motion', () => {
    it('appears at its full height on the spot', async () => {
      __setReduceMotionForTests(true);
      const height = makeHeight(0);
      const { getByTestId, rerender } = await render(<FacetStripReveal open={false} height={height}>{strip}</FacetStripReveal>);

      await rerender(<FacetStripReveal open height={height}>{strip}</FacetStripReveal>);

      expect(getByTestId('strip-body')).toBeTruthy();
      expect(height.value).toBeGreaterThan(0);
    });

    it('is gone the moment search closes, with no exit left to play', async () => {
      __setReduceMotionForTests(true);
      const height = makeHeight(0);
      const { queryByTestId, rerender } = await render(<FacetStripReveal open height={height}>{strip}</FacetStripReveal>);

      await rerender(<FacetStripReveal open={false} height={height}>{strip}</FacetStripReveal>);

      expect(queryByTestId('strip-body')).toBeNull();
      expect(height.value).toBe(0);
    });
  });
});
