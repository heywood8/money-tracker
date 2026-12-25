import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import * as Currency from '../../services/currency';
import * as haptics from '../../services/haptics';
import { BORDER_RADIUS, DURATION, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { fitAmount, isZeroAmount, typeAmountKey, typedAmountValue } from '../../utils/keypadAmount';
import { exampleAmount } from '../../utils/tourFigures';
import Tappable from '../Tappable';
import { StoryHeadline, StoryText } from '../yearReview/StoryText';
import { GOLD, GOLD_INK, NAVY_KEY, NAVY_MUTED, WHITE } from '../yearReview/palette';
import CategoryCoin from './CategoryCoin';
import Sparks from './Sparks';
import TourAmount from './TourAmount';
import { CurrencyChip } from './TourChip';
import TourKeypad from './TourKeypad';
import TourPanel, { ExampleTag } from './TourPanel';
import { COFFEE, tourCategories } from './tourCategories';
import { keyHeightIn, keypadPanel } from './tourLayout';

const CHIPS_IN_ROW = 4;
const RIPPLE = { color: `${GOLD}40` };
const WAKE_SPRING = { duration: 380, dampingRatio: 0.5 };
const WAKE_STAGGER_MS = 35;
const LAND_SPRING = { duration: 620, dampingRatio: 0.55 };
// The example types itself at the pace of a calm thumb.
const DEMO_KEY_MS = 170;
const DEMO_TAP_MS = 420;
// The chip stays lit this long, to be seen under the finger, before the form gives way.
const CHOSEN_MS = 180;
// The scripts that may be broken between any two characters. A word of the others, given a
// second line, would be cut in two for it instead of getting smaller.
const BREAKS_ANYWHERE = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/;

const Chip = ({ category, index, isAwake, isChosen, height, iconSize, t, onPress }) => {
  const wake = useSharedValue(isAwake ? 1 : 0);
  useEffect(() => {
    wake.value = isAwake
      ? withDelay(index * WAKE_STAGGER_MS, withSpring(1, WAKE_SPRING))
      : withTiming(0, { duration: DURATION.fast });
  }, [isAwake, index, wake]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.42 + 0.58 * Math.min(1, wake.value),
    transform: [{ scale: 0.95 + 0.05 * wake.value }],
  }));
  const name = t(category.nameKey);
  return (
    <Animated.View style={[styles.chipSlot, style]}>
      <Tappable
        onPress={() => onPress(category)}
        android_ripple={RIPPLE}
        style={[styles.chip, { height }, isChosen && styles.chosenChip]}
        accessibilityRole="button"
        accessibilityLabel={name}
        testID={`tour-category-${category.id}`}
      >
        <Icon name={category.icon} size={iconSize} color={isChosen ? GOLD_INK : GOLD} />
        <StoryText
          color={isChosen ? GOLD_INK : WHITE}
          style={styles.chipText}
          numberOfLines={BREAKS_ANYWHERE.test(name) ? 2 : 1}
          adjustsFontSizeToFit
        >
          {name}
        </StoryText>
      </Tappable>
    </Animated.View>
  );
};

Chip.propTypes = {
  category: PropTypes.object.isRequired,
  index: PropTypes.number.isRequired,
  isAwake: PropTypes.bool.isRequired,
  isChosen: PropTypes.bool.isRequired,
  height: PropTypes.number.isRequired,
  iconSize: PropTypes.number.isRequired,
  t: PropTypes.func.isRequired,
  onPress: PropTypes.func.isRequired,
};

/** The purchase, minted: what the user gets for two taps. */
const Minted = ({ purchase, currency, language, t, isCompact }) => {
  const reduced = useReducedMotion();
  const size = isCompact ? 112 : 148;
  const note = `${t(purchase.category.nameKey)} · ${t('today')}`;
  const land = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) land.value = withSpring(1, LAND_SPRING);
  }, [reduced, land]);
  const coinStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { translateY: (1 - land.value) * 90 },
      { rotateY: `${(1 - Math.min(1, land.value)) * -270}deg` },
      { scale: 0.35 + 0.65 * land.value },
    ],
  }));
  return (
    <Animated.View entering={FadeIn.duration(DURATION.fast)} style={styles.minted} testID="tour-record-done">
      <View>
        <Sparks from={size * 0.4} to={size * 0.95} delay={180} />
        <Animated.View style={coinStyle}>
          <CategoryCoin icon={purchase.category.icon} size={size} />
        </Animated.View>
      </View>
      <View style={styles.mintedWords}>
        <StoryHeadline size={isCompact ? 36 : 46} color={WHITE} style={styles.center} testID="tour-record-amount">
          {Currency.formatMoney(purchase.amount, currency, { language })}
        </StoryHeadline>
        <StoryText color={NAVY_MUTED} style={styles.mintedNote} numberOfLines={2}>{note}</StoryText>
      </View>
    </Animated.View>
  );
};

Minted.propTypes = {
  purchase: PropTypes.object.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
  isCompact: PropTypes.bool.isRequired,
};

/**
 * The quick-add form in small: the amount, the keypad and the categories under it, in the
 * order they have in the app. What is recorded here is the user's first real operation,
 * and what is not going to be says so: nobody should look for it in the app later.
 *
 * @param {boolean} isExample Nothing recorded here is kept.
 * @param {boolean} isDemo The user asked for an example: the form fills itself in, out of
 *   reach until it has.
 * @param {function(Object): void} onRecord Gets `{ amount, category, seconds, isExample }`;
 *   `seconds` is how long it took the user, or null.
 */
const RecordStage = ({ layout, currency, language, t, purchase, isExample, isDemo, onRecord, onCurrencyPress }) => {
  const { stage, isCompact } = layout;
  const panel = keypadPanel(layout);
  const decimals = Currency.getDecimalPlaces(currency);
  // Undoing gives the user's own figure back to be put right, and not the example's.
  const [amount, setAmount] = useState(purchase && !purchase.isExample ? purchase.amount : '');
  // The time it takes is the point of the page, and it starts with the first key.
  const startedAtRef = useRef(null);

  useEffect(() => {
    setAmount((current) => fitAmount(current, decimals));
  }, [decimals]);

  const typeKey = useCallback((key) => {
    startedAtRef.current ??= Date.now();
    setAmount((current) => typeAmountKey(current, key, decimals));
  }, [decimals]);

  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const [chosen, setChosen] = useState(null);
  const choose = useCallback((category) => {
    if (isZeroAmount(amount)) {
      haptics.error();
      shake.value = withSequence(...[9, -8, 6, -4, 0].map((x) => withTiming(x, { duration: 55 })));
      return;
    }
    haptics.success();
    // Not timed when it was not the user, or when only the category was put right.
    const isTimed = !isDemo && startedAtRef.current !== null;
    const seconds = isTimed ? Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)) : null;
    setChosen({ amount: typedAmountValue(amount), category, seconds, isExample: isExample || isDemo });
  }, [amount, shake, isDemo, isExample]);
  useEffect(() => {
    if (!chosen) return undefined;
    const timer = setTimeout(() => {
      startedAtRef.current = null;
      setChosen(null);
      onRecord(chosen);
    }, CHOSEN_MS);
    return () => clearTimeout(timer);
  }, [chosen, onRecord]);

  const chooseRef = useRef(choose);
  useEffect(() => { chooseRef.current = choose; }, [choose]);
  useEffect(() => {
    if (!isDemo) return undefined;
    setAmount('');
    startedAtRef.current = null;
    const keys = [...exampleAmount(currency, 1)];
    const timers = keys.map((key, index) => setTimeout(() => typeKey(key), (index + 1) * DEMO_KEY_MS));
    timers.push(setTimeout(() => chooseRef.current(COFFEE), keys.length * DEMO_KEY_MS + DEMO_TAP_MS));
    return () => {
      timers.forEach(clearTimeout);
      setAmount('');
    };
  }, [isDemo, currency, typeKey]);

  const chipsHeight = panel.chipRows * panel.chipHeight + (panel.chipRows - 1) * panel.keyGap;
  const keyHeight = keyHeightIn(
    stage.height - 2 * panel.padding - panel.amountHeight - chipsHeight - 2 * panel.gap - 2, panel.keyGap,
  );
  const categories = tourCategories(panel.chipRows * CHIPS_IN_ROW);
  const rows = Array.from({ length: panel.chipRows }, (_, row) => (
    categories.slice(row * CHIPS_IN_ROW, (row + 1) * CHIPS_IN_ROW)
  ));

  return (
    <TourPanel box={stage} style={[styles.panel, { padding: panel.padding }]}>
      {isExample || isDemo || purchase?.isExample
        ? <ExampleTag t={t} style={[styles.tag, { top: panel.padding, right: panel.padding }]} />
        : null}
      {purchase ? (
        <Minted purchase={purchase} currency={currency} language={language} t={t} isCompact={isCompact} />
      ) : (
        <Animated.View
          entering={FadeIn.duration(DURATION.fast)}
          style={[styles.form, { gap: panel.gap }]}
          pointerEvents={isDemo ? 'none' : 'auto'}
        >
          <View style={[styles.amountRow, { height: panel.amountHeight }]}>
            <View style={styles.chipWidth}>
              <CurrencyChip currency={currency} t={t} onPress={onCurrencyPress} />
            </View>
            <Animated.View style={[styles.amount, shakeStyle]}>
              <TourAmount amount={amount} language={language} size={panel.amount} isActive testID="tour-amount" />
            </Animated.View>
            {/* As wide as the chip, which puts the amount in the middle of the keys. */}
            <View style={styles.chipWidth} />
          </View>
          <TourKeypad keyHeight={keyHeight} gap={panel.keyGap} decimals={decimals} onKey={typeKey} t={t} />
          <View style={{ gap: panel.keyGap }}>
            {rows.map((row, rowIndex) => (
              <View key={row[0].id} style={[styles.chipRow, { gap: panel.keyGap }]}>
                {row.map((category, index) => (
                  <Chip
                    key={category.id}
                    category={category}
                    index={rowIndex * CHIPS_IN_ROW + index}
                    isAwake={!isZeroAmount(amount)}
                    isChosen={chosen?.category.id === category.id}
                    height={panel.chipHeight}
                    iconSize={panel.chipIcon}
                    t={t}
                    onPress={choose}
                  />
                ))}
              </View>
            ))}
          </View>
        </Animated.View>
      )}
    </TourPanel>
  );
};

RecordStage.propTypes = {
  layout: PropTypes.object.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
  purchase: PropTypes.shape({
    amount: PropTypes.string.isRequired,
    category: PropTypes.shape({ icon: PropTypes.string, nameKey: PropTypes.string }).isRequired,
    isExample: PropTypes.bool,
  }),
  isExample: PropTypes.bool.isRequired,
  isDemo: PropTypes.bool.isRequired,
  onRecord: PropTypes.func.isRequired,
  onCurrencyPress: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  amount: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  amountRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  center: {
    textAlign: 'center',
  },
  chip: {
    alignItems: 'center',
    backgroundColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.lg,
    gap: 2,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  chipRow: {
    flexDirection: 'row',
  },
  chipSlot: {
    flex: 1,
  },
  chipText: {
    fontSize: FONT_SIZE.caption,
    fontWeight: FONT_WEIGHT.medium,
    lineHeight: 13,
    textAlign: 'center',
  },
  chipWidth: {
    alignItems: 'flex-start',
    width: 68,
  },
  chosenChip: {
    backgroundColor: GOLD,
  },
  form: {
    flex: 1,
    justifyContent: 'space-between',
  },
  minted: {
    alignItems: 'center',
    flex: 1,
    gap: SPACING.xl,
    justifyContent: 'center',
  },
  mintedNote: {
    fontSize: FONT_SIZE.lg,
    textAlign: 'center',
  },
  mintedWords: {
    alignItems: 'center',
    alignSelf: 'stretch',
  },
  panel: {
    overflow: 'hidden',
  },
  tag: {
    position: 'absolute',
  },
});

export default memo(RecordStage);
