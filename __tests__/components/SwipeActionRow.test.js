import React from 'react';
import { Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import SwipeActionRow from '../../app/components/SwipeActionRow';

let mockSwipeableProps;
jest.mock('react-native-gesture-handler', () => ({
  Swipeable: (props) => {
    mockSwipeableProps = props;
    return props.children;
  },
}));

describe('SwipeActionRow', () => {
  it('leaves rightward drags to the panel until it is open, and again once closed', async () => {
    const { getByText } = await render(
      <SwipeActionRow renderAction={() => null}><Text>Row</Text></SwipeActionRow>,
    );
    expect(getByText('Row')).toBeTruthy();
    expect(mockSwipeableProps.dragOffsetFromLeftEdge).toBe(Number.MAX_SAFE_INTEGER);

    await act(() => mockSwipeableProps.onSwipeableWillOpen('right'));
    // Below the 12px at which the notification tabs take a drag.
    expect(mockSwipeableProps.dragOffsetFromLeftEdge).toBeLessThan(12);

    await act(() => mockSwipeableProps.onSwipeableWillClose('right'));
    expect(mockSwipeableProps.dragOffsetFromLeftEdge).toBe(Number.MAX_SAFE_INTEGER);
  });
});
