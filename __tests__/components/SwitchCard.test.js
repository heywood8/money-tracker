import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import { SwitchCard, SwitchCardRow } from '../../app/components/SwitchCard';

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: { text: '#000', mutedText: '#888', border: '#ddd', primary: '#6200ee', surface: '#fff' },
  }),
}));

const dividerWidth = (utils, testID) =>
  StyleSheet.flatten(utils.getByTestId(testID).props.style).borderBottomWidth;

describe('SwitchCard', () => {
  it('shows each row title as written, with its hint under it', async () => {
    const { getByText } = await render(
      <SwitchCard>
        <SwitchCardRow title="Hide from charts" hint="Won't appear in the donut" value={false} onValueChange={jest.fn()} />
      </SwitchCard>,
    );
    expect(getByText('Hide from charts')).toBeTruthy();
    expect(getByText("Won't appear in the donut")).toBeTruthy();
  });

  it('draws a divider under every shown row but the last, skipping rows left out', async () => {
    const showHidden = false;
    const utils = await render(
      <SwitchCard>
        <SwitchCardRow testID="a" title="A" value onValueChange={jest.fn()} />
        {showHidden && <SwitchCardRow testID="hidden" title="Hidden" value onValueChange={jest.fn()} />}
        <SwitchCardRow testID="b" title="B" value={false} onValueChange={jest.fn()} />
      </SwitchCard>,
    );
    expect(dividerWidth(utils, 'a-row')).toBe(1);
    expect(dividerWidth(utils, 'b-row')).toBeUndefined();
    expect(utils.queryByTestId('hidden-row')).toBeNull();
  });

  it('renders nothing when no row is shown', async () => {
    const { queryByTestId } = await render(
      <SwitchCard testID="card">
        {null}
      </SwitchCard>,
    );
    expect(queryByTestId('card')).toBeNull();
  });

  it('passes the new value to the host', async () => {
    const onValueChange = jest.fn();
    const { getByTestId } = await render(
      <SwitchCard>
        <SwitchCardRow testID="toggle" title="A" value={false} onValueChange={onValueChange} />
      </SwitchCard>,
    );
    fireEvent(getByTestId('toggle'), 'valueChange', true);
    expect(onValueChange).toHaveBeenCalledWith(true);
  });
});
