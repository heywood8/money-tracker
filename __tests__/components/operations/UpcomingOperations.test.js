import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { withSequence } from 'react-native-reanimated';
import UpcomingOperations, { CLOSED_ROW_LIMIT, OPEN_ROW_STEP } from '../../../app/components/operations/UpcomingOperations';
import en from '../../../assets/i18n/en.json';
import ru from '../../../assets/i18n/ru.json';

const colors = {
  background: '#f8f8f8', surface: '#ffffff', primary: '#007AFF', primaryStrong: '#0057B8', text: '#111111',
};
const translate = (dictionary) => (key) => dictionary[key] ?? key;
const ops = (count) => Array.from({ length: count }, (_, i) => ({ id: i + 1, date: '2999-01-01' }));

describe('UpcomingOperations', () => {
  const onToggle = jest.fn();
  const element = (props = {}) => (
    <UpcomingOperations
      operations={ops(2)}
      spendingSums={{ USD: '1215.49' }}
      expanded={false}
      onToggle={onToggle}
      drawer={{ height: { value: 0 }, contentHeight: { value: 0 }, onContentLayout: jest.fn() }}
      renderRow={(operation, index, isLast) => (
        <Text key={operation.id} testID={`row-${index}`}>{isLast ? 'last' : 'row'}</Text>
      )}
      language="en"
      colors={colors}
      t={translate(en)}
      {...props}
    />
  );

  beforeEach(() => jest.clearAllMocks());

  it('says how many are ahead and what they will spend', async () => {
    const { getByText, getByLabelText } = await render(element());

    expect(getByText('2 upcoming operations')).toBeTruthy();
    expect(getByText('-$1,215.49')).toBeTruthy();
    expect(getByLabelText('2 upcoming operations, -$1,215.49')).toBeTruthy();
  });

  it.each([[1, '1 операция впереди'], [3, '3 операции впереди'], [11, '11 операций впереди']])(
    'agrees with the number in Russian: %i',
    async (count, label) => {
      const { getByText } = await render(element({ operations: ops(count), language: 'ru', t: translate(ru) }));

      expect(getByText(label)).toBeTruthy();
    },
  );

  it('names a total per currency, and none when nothing is spent', async () => {
    const { getByTestId, queryByTestId, getByLabelText, rerender } = await render(
      element({ spendingSums: { USD: '10', EUR: '5.5' } }),
    );
    expect(getByTestId('upcoming-total')).toHaveTextContent('-$10.00, -€5.50');

    await rerender(element({ spendingSums: {} }));
    expect(queryByTestId('upcoming-total')).toBeNull();
    expect(getByLabelText('2 upcoming operations')).toBeTruthy();
  });

  it('asks for the opposite state on a tap', async () => {
    const { getByTestId, rerender } = await render(element());
    expect(getByTestId('upcoming-strip').props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(getByTestId('upcoming-strip'));
    expect(onToggle).toHaveBeenLastCalledWith(true);

    await rerender(element({ expanded: true }));
    expect(getByTestId('upcoming-strip').props.accessibilityState).toMatchObject({ expanded: true });
    await fireEvent.press(getByTestId('upcoming-strip'));
    expect(onToggle).toHaveBeenLastCalledWith(false);
  });

  it('keeps a closed drawer from fingers and from TalkBack', async () => {
    const { getByTestId, rerender } = await render(element());
    const drawer = () => getByTestId('upcoming-drawer', { includeHiddenElements: true });
    expect(drawer().props).toMatchObject({
      pointerEvents: 'none', importantForAccessibility: 'no-hide-descendants',
    });

    await rerender(element({ expanded: true }));
    expect(drawer().props).toMatchObject({ pointerEvents: 'auto', importantForAccessibility: 'auto' });
  });

  it('mounts a long drawer in portions', async () => {
    const hidden = { includeHiddenElements: true };
    const onShowMore = jest.fn();
    const total = OPEN_ROW_STEP * 2 + 5;
    const long = (props) => element({ operations: ops(total), onShowMore, ...props });
    const { queryAllByText, queryByTestId, getByText, rerender } = await render(long());
    const mounted = () => queryAllByText(/^(row|last)$/, hidden).length;
    expect(getByText(`${total} upcoming operations`)).toBeTruthy();
    expect(mounted()).toBe(CLOSED_ROW_LIMIT);
    expect(queryAllByText('last', hidden)).toHaveLength(1);
    expect(queryByTestId('upcoming-show-more', hidden)).toBeNull();

    await rerender(long({ expanded: true }));
    expect(mounted()).toBe(OPEN_ROW_STEP);
    await fireEvent.press(getByText(`Show ${OPEN_ROW_STEP} more`));
    expect(onShowMore).toHaveBeenCalledTimes(1);

    await rerender(long({ expanded: true, rowLimit: OPEN_ROW_STEP * 2 }));
    expect(getByText('Show 5 more')).toBeTruthy();

    await rerender(long({ expanded: true, rowLimit: OPEN_ROW_STEP * 3 }));
    expect(mounted()).toBe(total);
    expect(queryByTestId('upcoming-show-more')).toBeNull();
  });

  it('flashes when an operation joins, not when the strip mounts', async () => {
    const { rerender } = await render(element({ pulse: 3 }));
    expect(withSequence).not.toHaveBeenCalled();

    await rerender(element({ pulse: 4 }));
    expect(withSequence).toHaveBeenCalledTimes(1);
  });

  it('measures the rows at their own height, out of the drawer that clips them', async () => {
    const onContentLayout = jest.fn();
    const { getByTestId } = await render(element({
      drawer: { height: { value: 0 }, contentHeight: { value: 0 }, onContentLayout },
    }));
    const content = getByTestId('upcoming-content', { includeHiddenElements: true });
    expect(StyleSheet.flatten(content.props.style).position).toBe('absolute');

    const event = { nativeEvent: { layout: { height: 113 } } };
    await fireEvent(content, 'layout', event);
    expect(onContentLayout).toHaveBeenCalledWith(event);
  });
});
