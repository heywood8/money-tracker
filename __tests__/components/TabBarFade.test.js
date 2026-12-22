/**
 * The fade behind the tab bar: drawn over a whole page by the navigator, or
 * placed by a screen under what it floats above the bar (add button, undo bar).
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { render } from '@testing-library/react-native';
import TabBarFade, { TabPageFade } from '../../app/components/TabBarFade';
import {
  TabBarControlProvider,
  TabBarStateProvider,
  TabSlotProvider,
} from '../../app/contexts/TabBarContext';

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: { background: '#FFFFFF' } }),
}));

const STATE = { barHeight: 96, hideRequests: {}, fadeClaims: {} };

const page = (children, { state = STATE, control = null } = {}) => (
  <TabBarControlProvider value={control}>
    <TabBarStateProvider value={state}>
      <TabSlotProvider value="Budget">{children}</TabSlotProvider>
    </TabBarStateProvider>
  </TabBarControlProvider>
);

describe('TabBarFade', () => {
  it('claims the page while mounted, and gives it back', async () => {
    const release = jest.fn();
    const control = { claimFade: jest.fn(() => release) };
    const { unmount } = await render(page(<TabBarFade />, { control }));

    expect(control.claimFade).toHaveBeenCalledWith('Budget');
    expect(release).not.toHaveBeenCalled();

    await unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });

  // Regression: an elevation here would lift the fade back over the undo bar,
  // whose wrapper has none.
  it('takes no elevation of its own, unlike the page fade', async () => {
    const own = await render(page(<TabBarFade />));
    expect(StyleSheet.flatten(own.getByTestId('tab-gradient-Budget').props.style).elevation).toBeUndefined();
    await own.unmount();

    const whole = await render(page(<TabPageFade />));
    expect(StyleSheet.flatten(whole.getByTestId('tab-gradient-Budget').props.style).elevation).toBe(8);
  });

  it('leaves the page to the fade its screen placed', async () => {
    const { queryByTestId } = await render(
      page(<TabPageFade />, { state: { ...STATE, fadeClaims: { Budget: 1 } } }),
    );
    expect(queryByTestId('tab-gradient-Budget')).toBeNull();
  });

  it('goes with the bar while a form on this tab hides it, and only then', async () => {
    const hidden = await render(page(<TabBarFade />, { state: { ...STATE, hideRequests: { Budget: 1 } } }));
    expect(hidden.queryByTestId('tab-gradient-Budget')).toBeNull();
    await hidden.unmount();

    const other = await render(page(<TabBarFade />, { state: { ...STATE, hideRequests: { Accounts: 1 } } }));
    expect(other.getByTestId('tab-gradient-Budget')).toBeTruthy();
  });

  it('renders nothing outside the navigator', async () => {
    const { queryByTestId } = await render(<View><TabBarFade /></View>);
    expect(queryByTestId('tab-gradient-solid')).toBeNull();
  });
});
