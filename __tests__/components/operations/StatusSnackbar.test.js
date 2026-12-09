import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import StatusSnackbar from '../../../app/components/operations/StatusSnackbar';

const colors = {
  surface: '#FFFFFF',
  border: '#E0E0E0',
  primary: '#007AFF',
  text: '#000000',
};

describe('StatusSnackbar', () => {
  it('shows the status text', async () => {
    const { getByTestId } = await render(
      <StatusSnackbar message="Uploading to Drive 2/3" cancelLabel="Cancel" colors={colors} />,
    );

    expect(getByTestId('status-snackbar-message')).toHaveTextContent('Uploading to Drive 2/3');
  });

  it('announces status changes politely', async () => {
    const { getByTestId } = await render(
      <StatusSnackbar message="Preparing" cancelLabel="Cancel" colors={colors} />,
    );

    expect(getByTestId('status-snackbar-message').props.accessibilityLiveRegion).toBe('polite');
  });

  it('calls onCancel from the cancel action, named for TalkBack', async () => {
    const onCancel = jest.fn();
    const { getByLabelText } = await render(
      <StatusSnackbar message="Preparing" cancelLabel="Cancel" colors={colors} onCancel={onCancel} />,
    );

    await fireEvent.press(getByLabelText('Cancel'));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('omits the cancel action when the job cannot be cancelled', async () => {
    const { queryByTestId } = await render(
      <StatusSnackbar message="Preparing" cancelLabel="Cancel" colors={colors} />,
    );

    expect(queryByTestId('status-snackbar-cancel')).toBeNull();
  });
});
