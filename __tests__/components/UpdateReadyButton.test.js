import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import UpdateReadyButton from '../../app/components/UpdateReadyButton';

let mockIsUpdateReady = false;
let mockIsDownloading = false;
const mockInstallReadyUpdate = jest.fn();

jest.mock('../../app/contexts/UpdateDownloadContext', () => ({
  useUpdateDownload: () => ({
    isUpdateReady: mockIsUpdateReady,
    isDownloading: mockIsDownloading,
    installReadyUpdate: mockInstallReadyUpdate,
  }),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key }),
}));

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: { primaryFill: '#0062CC', onPrimaryFill: '#ffffff' } }),
}));

describe('UpdateReadyButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsUpdateReady = false;
    mockIsDownloading = false;
  });

  it.each([
    ['a download or install is running', () => { mockIsDownloading = true; }, {}],
    ['the host hides it', () => {}, { hidden: true }],
    ['the tab bar is not measured yet', () => {}, { bottom: 0 }],
  ])('hides while %s', async (_label, arrange, props) => {
    mockIsUpdateReady = true;
    arrange();
    const { queryByTestId } = await render(<UpdateReadyButton bottom={80} {...props} />);
    expect(queryByTestId('update-ready-button')).toBeNull();
  });

  it('renders nothing while no downloaded update is waiting', async () => {
    const { queryByTestId } = await render(<UpdateReadyButton bottom={80} />);
    expect(queryByTestId('update-ready-button')).toBeNull();
  });

  it('shows an install button once an update is ready', async () => {
    mockIsUpdateReady = true;
    const { getByTestId, getByText } = await render(<UpdateReadyButton bottom={80} />);

    const button = getByTestId('update-ready-button');
    expect(getByText('update_ready_button')).toBeTruthy();
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityHint).toBe('update_ready_hint');
  });

  it('starts the install on tap', async () => {
    mockIsUpdateReady = true;
    const { getByTestId } = await render(<UpdateReadyButton bottom={80} />);

    fireEvent.press(getByTestId('update-ready-button'));

    expect(mockInstallReadyUpdate).toHaveBeenCalledTimes(1);
  });

  it('floats above the tab bar without catching taps beside it', async () => {
    mockIsUpdateReady = true;
    const { getByTestId } = await render(<UpdateReadyButton bottom={80} />);

    // Walk up to the absolutely positioned row.
    let node = getByTestId('update-ready-button');
    while (node && node.props.pointerEvents !== 'box-none') node = node.parent;
    expect(node).toBeTruthy();
    const style = StyleSheet.flatten(node.props.style);
    expect(style.position).toBe('absolute');
    expect(style.bottom).toBeGreaterThan(80);
    // Clear of the add button's column on the right.
    expect(style.right).toBeGreaterThanOrEqual(72);
  });
});
