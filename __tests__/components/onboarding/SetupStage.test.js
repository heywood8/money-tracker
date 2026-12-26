import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { fireEvent, render } from '@testing-library/react-native';
import SetupStage, { SETUP_ACCOUNTS } from '../../../app/components/onboarding/SetupStage';
import { tourLayout } from '../../../app/components/onboarding/tourLayout';
import en from '../../../assets/i18n/en.json';

jest.mock('../../../app/services/haptics', () => ({ keyPress: jest.fn(), selection: jest.fn() }));

const t = (key) => en[key] ?? key;
const layout = tourLayout({ width: 412, height: 915, top: 38, bottom: 24, fontScale: 1 });

/** Keeps the balances the way the tour does. */
const Host = ({ currency = 'USD', language = 'en', start = { card: '', cash: '' }, onCurrencyPress = () => {} }) => {
  const [balances, setBalances] = useState(start);
  const [active, setActive] = useState('card');
  return (
    <SetupStage
      layout={layout}
      currency={currency}
      language={language}
      t={t}
      balances={balances}
      active={active}
      onType={(id, change) => setBalances((current) => ({ ...current, [id]: change(current[id]) }))}
      onActivate={setActive}
      onCurrencyPress={onCurrencyPress}
    />
  );
};

Host.propTypes = {
  currency: PropTypes.string,
  language: PropTypes.string,
  start: PropTypes.object,
  onCurrencyPress: PropTypes.func,
};

describe('SetupStage', () => {
  const type = async ({ getByTestId }, keys) => {
    for (const key of keys) await fireEvent.press(getByTestId(`tour-key-${key}`));
  };
  const balanceOf = ({ getByTestId }, id) => getByTestId(`tour-balance-${id}`).props.children;

  it('types into the card first, and into the cash once that is chosen', async () => {
    const screen = await render(<Host />);
    await type(screen, ['1', '2', '5', '0']);
    await fireEvent.press(screen.getByTestId('tour-box-cash'));
    await type(screen, ['8', '0', 'back']);

    expect(balanceOf(screen, 'card')).toBe('1,250');
    expect(balanceOf(screen, 'cash')).toBe('8');
  });

  it('says to a screen reader which account the keys go to, and what is on it', async () => {
    const screen = await render(<Host start={{ card: '300.', cash: '' }} />);
    const [card, cash] = SETUP_ACCOUNTS.map(({ id }) => screen.getByTestId(`tour-box-${id}`));

    expect(card.props.accessibilityState).toEqual({ checked: true });
    expect(card.props.accessibilityLabel).toBe(`${en.tour_card}: 300`);
    expect(cash.props.accessibilityState).toEqual({ checked: false });
    expect(cash.props.accessibilityLabel).toBe(`${en.tour_cash}: 0`);
  });

  it('adds the two up, and leaves one alone', async () => {
    const screen = await render(<Host start={{ card: '0.1', cash: '' }} />);
    expect(screen.queryByTestId('tour-total')).toBeNull();

    await fireEvent.press(screen.getByTestId('tour-box-cash'));
    await type(screen, ['0', '.']);
    expect(screen.queryByTestId('tour-total')).toBeNull();
    await type(screen, ['2']);
    // Not 0.30000000000000004.
    expect(screen.getByTestId('tour-total').props.children).toBe('= $0.30');
  });

  it('types whole units in a currency that has nothing smaller', async () => {
    const screen = await render(<Host currency="AMD" />);
    expect(screen.queryByTestId('tour-key-.')).toBeNull();
    await type(screen, ['5', '00', '00']);

    expect(balanceOf(screen, 'card')).toBe('50,000');
  });

  it('offers another currency', async () => {
    const onCurrencyPress = jest.fn();
    const screen = await render(<Host onCurrencyPress={onCurrencyPress} />);
    const chip = screen.getByTestId('tour-currency');
    await fireEvent.press(chip);

    expect(chip.props.accessibilityLabel).toMatch(new RegExp(`^${en.currency}: `));
    expect(onCurrencyPress).toHaveBeenCalledTimes(1);
  });
});
