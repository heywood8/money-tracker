import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { CurrencyChip, LanguageChip } from '../../../app/components/onboarding/TourChip';
import { TourBar, TourButton, TourDots, TourLink } from '../../../app/components/onboarding/TourChrome';
import TourSheet from '../../../app/components/onboarding/TourSheet';
import { tourLayout } from '../../../app/components/onboarding/tourLayout';
import en from '../../../assets/i18n/en.json';

const t = (key) => en[key] ?? key;
const layout = tourLayout({ width: 412, height: 915, top: 38, bottom: 24, fontScale: 1 });

describe('TourBar', () => {
  it('has a way back only where there is one', async () => {
    const onBack = jest.fn();
    const { getByTestId, queryByTestId, rerender } = await render(<TourBar layout={layout} backLabel={en.back} />);
    expect(queryByTestId('tour-back')).toBeNull();

    await rerender(<TourBar layout={layout} backLabel={en.back} onBack={onBack} end={<Text>end</Text>} />);
    const back = getByTestId('tour-back');
    expect(back.props.accessibilityLabel).toBe(en.back);
    await fireEvent.press(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('TourDots', () => {
  it('counts the pages after the first one', async () => {
    const { getByTestId } = await render(<TourDots pageCount={6} page={2} progress={{ value: 2 }} />);
    const dots = getByTestId('tour-dots');

    expect(dots.props.accessibilityRole).toBe('progressbar');
    expect(dots.props.accessibilityValue).toEqual({ min: 1, max: 5, now: 2 });
    expect(dots.children).toHaveLength(5);
  });

  it('is nothing to a screen reader on the first page, which is not a step', async () => {
    const { queryByTestId, getByTestId } = await render(<TourDots pageCount={6} page={0} progress={{ value: 0 }} />);

    expect(queryByTestId('tour-dots')).toBeNull();
    expect(getByTestId('tour-dots', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('TourButton', () => {
  it('works as an outline as well as filled, and not when it is off', async () => {
    const onPress = jest.fn();
    const button = (props) => <TourButton label="Next" onPress={onPress} testID="button" {...props} />;
    const { getByTestId, rerender } = await render(button({ isQuiet: true }));
    await fireEvent.press(getByTestId('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(getByTestId('button').props.accessibilityLabel).toBe('Next');

    await rerender(button({ disabled: true }));
    await fireEvent.press(getByTestId('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(getByTestId('button').props.accessibilityState).toEqual({ disabled: true });
  });
});

describe('TourLink', () => {
  it('is a button by its words', async () => {
    const onPress = jest.fn();
    const { getByTestId } = await render(<TourLink label="Skip" onPress={onPress} testID="link" />);
    const link = getByTestId('link');
    await fireEvent.press(link);

    expect(link.props.accessibilityRole).toBe('button');
    expect(link.props.accessibilityLabel).toBe('Skip');
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('the chips', () => {
  it('name the language in itself', async () => {
    const onPress = jest.fn();
    const { getByTestId, getByText } = await render(<LanguageChip language="ru" t={t} onPress={onPress} />);
    getByText('Русский');
    const chip = getByTestId('tour-language');
    expect(chip.props.accessibilityLabel).toBe(`${en.language}: Русский`);
    await fireEvent.press(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('show the code of a language they have no name for', async () => {
    const { getByText } = await render(<LanguageChip language="xx" t={t} onPress={() => {}} />);

    getByText('xx');
  });

  it('show the currency by its code and read it by its name', async () => {
    const { getByTestId, getByText } = await render(<CurrencyChip currency="GEL" t={t} onPress={() => {}} />);
    getByText('GEL');

    expect(getByTestId('tour-currency').props.accessibilityLabel).toMatch(/^Currency: \w+/i);
  });
});

describe('TourSheet', () => {
  const options = [
    { id: 'de', mark: 'DE', name: 'Deutsch', note: 'German' },
    { id: 'en', mark: 'EN', name: 'English' },
  ];
  const show = (props) => {
    const handlers = { onSelect: jest.fn(), onClose: jest.fn() };
    return render(
      <TourSheet visible title="Language" options={options} selected="en" testIDPrefix="list" {...handlers} {...props} />,
    ).then((screen) => ({ ...screen, ...handlers }));
  };

  it('is a list to choose one from, with the choice marked', async () => {
    const { getByTestId, getByText, getAllByTestId } = await show();

    getByText('Language');
    getByText('German');
    expect(getByTestId('list-de').props.accessibilityLabel).toBe('Deutsch, German');
    expect(getByTestId('list-en').props.accessibilityLabel).toBe('English');
    expect(getByTestId('list-de').props.accessibilityState).toEqual({ checked: false });
    expect(getByTestId('list-en').props.accessibilityState).toEqual({ checked: true });
    expect(getAllByTestId('icon-check')).toHaveLength(1);
  });

  it('gives the choice and closes', async () => {
    const { getByTestId, onSelect, onClose } = await show();
    await fireEvent.press(getByTestId('list-de'));

    expect(onSelect).toHaveBeenCalledWith('de');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is not there until it is asked for', async () => {
    const { queryByText } = await show({ visible: false });

    expect(queryByText('Deutsch')).toBeNull();
  });
});
