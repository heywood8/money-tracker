import React from 'react';
import { Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import UpcomingPullArea from '../../../app/components/operations/UpcomingPullArea';
import { useUpcomingPull } from '../../../app/hooks/useUpcomingDrawer';

jest.mock('../../../app/hooks/useUpcomingDrawer', () => ({ useUpcomingPull: jest.fn(() => ({})) }));

const lastEnabled = () => useUpcomingPull.mock.calls.at(-1)[1].enabled;

describe('UpcomingPullArea', () => {
  const onRefresh = jest.fn();
  const area = (props = {}, ref = undefined) => (
    <UpcomingPullArea ref={ref} drawer={{}} active onReveal={jest.fn()} onRefresh={onRefresh} {...props}>
      <Text testID="list">list</Text>
    </UpcomingPullArea>
  );

  it('takes a pull only at the top of the list', async () => {
    const ref = React.createRef();
    await render(area({}, ref));
    expect(lastEnabled()).toBe(true);

    await act(async () => ref.current.reportOffset(3));
    expect(lastEnabled()).toBe(false);

    await act(async () => ref.current.reportOffset(0));
    expect(lastEnabled()).toBe(true);
  });

  it('keeps the list mounted, and the pull off, with no closed drawer', async () => {
    const { getByTestId } = await render(area({ active: false }));

    expect(getByTestId('list')).toBeTruthy();
    expect(lastEnabled()).toBe(false);
  });

  // Leaving search gives the list its refresh control back, which mounts a new
  // ScrollView at its top without a scroll event.
  it('takes the list for being at its top once the refresh control comes or goes', async () => {
    const ref = React.createRef();
    const { rerender } = await render(area({ onRefresh: null }, ref));
    await act(async () => ref.current.reportOffset(400));
    expect(lastEnabled()).toBe(false);

    await rerender(area({ onRefresh }, ref));

    expect(lastEnabled()).toBe(true);
  });
});
