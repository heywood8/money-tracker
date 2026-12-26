import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import PropTypes from 'prop-types';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, cancelAnimation, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import currencies from '../../../assets/currencies.json';
import usePennyRoll from '../../hooks/usePennyRoll';
import * as Currency from '../../services/currency';
import * as haptics from '../../services/haptics';
import { getCurrencyName } from '../../utils/currencyName';
import { guessCurrency } from '../../utils/deviceLocale';
import { fitAmount, isZeroAmount, typedAmountValue } from '../../utils/keypadAmount';
import { SPRING_SETTLE, clampWithRubberband, swipePageTarget } from '../../utils/motion';
import { exampleAmount } from '../../utils/tourFigures';
import { HOP_LENGTH, freeze, hop, idle, settle, usePennyPose } from '../startup/pennyMoves';
import { NAVY } from '../yearReview/palette';
import AheadStage, { aheadAmount } from './AheadStage';
import BankStage from './BankStage';
import HelloStage from './HelloStage';
import HelloWords from './HelloWords';
import PlanStage from './PlanStage';
import RecordStage from './RecordStage';
import SetupStage, { SETUP_ACCOUNTS } from './SetupStage';
import { TourBar, TourButton, TourDots, TourLink } from './TourChrome';
import TourFinale from './TourFinale';
import TourPage, { TourWords } from './TourPage';
import TourPenny from './TourPenny';
import TourSheet from './TourSheet';
import { TODAY, daysInMonth } from './monthCurve';
import { COFFEE } from './tourCategories';
import {
  PLAN_FIXED_STEPS, PLAN_LEAST, PLAN_MOST, PLAN_START, aheadLayout, bankLayout, helloLayout, perchedOn, planLayout,
  splashSpot, tourLayout,
} from './tourLayout';

const STORY = ['hello', 'record', 'bank', 'ahead', 'plan'];
const SETUP = 'setup';
const FINALE = 'finale';

/** Over the stages. The first and the last page have words of their own. */
const WORDS = {
  record: { title: 'tour_record_title', body: 'tour_record_body' },
  bank: { title: 'tour_bank_title', body: 'tour_bank_body' },
  ahead: { title: 'tour_ahead_title', body: 'tour_ahead_body' },
  plan: { title: 'tour_plan_title', body: 'tour_plan_body' },
  [SETUP]: { title: 'tour_setup_title', body: 'tour_setup_body' },
};

const MAX_FONT_SCALE = 1.2;
// The first moments after the splash screen: she hops where it left her, moves up to make
// room for the words, and the purchases come to her mind.
const ARRIVE_HOP_AT = 240;
const ARRIVE_MOVE_AT = 620;
const ARRIVE_MOVE_MS = 640;
const ARRIVE_WORDS_AT = 1000;
const ARRIVE_MEMORIES_AT = 1120;
const WORDS_MS = 420;
// A page turned by the button takes long enough to watch her roll.
const TURN_MS = 560;
const TURN_EASING = Easing.inOut(Easing.cubic);
// Skipping pages rolls past none of them: what is on screen fades into where it goes.
const JUMP_OUT_MS = 160;
const JUMP_IN_MS = 240;
// The coin of the Year in Review turns the same way.
const FLIP_SPRING = { stiffness: 45, damping: 8.5, mass: 1 };
const FLIP_BACK_MS = 460;
const LEAVE_MS = 620;
// Slower than this, how long it took is no longer the thing to say.
const QUICK_RECORD_S = 20;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * The first-launch tour: Penny introduces herself and rolls from page to page, and every
 * page is one thing to do. What the user does on them is their own first data.
 *
 * It starts and ends with her where the splash screen draws her, on the same colour, so
 * the host can put it between the splash and the app without a seam.
 *
 * @param {boolean} hasSetup Ask for the balances and open the books at the end. Without it
 *   the tour only shows the app, to someone who has it already, and keeps nothing.
 * @param {boolean} isReplay Opened from the settings: she does not arrive, and does not
 *   go home at the end.
 * @param {boolean} opensOnSetup Start on the balances, with the story a swipe back: for
 *   someone who knows it.
 * @param {string} [ownCurrency] What the example figures are in. The phone's, by default.
 * @param {React.ReactNode} corner What the first page has at the end of the bar, and the
 *   page the tour opens on if that is another one.
 * @param {function(Object): Promise} onStart The user's own money: `{ currency, accounts,
 *   purchase }`. Rejects when it could not be saved.
 * @param {function(): Promise} onSample Look around with made-up data.
 * @param {function(Object): Promise} onBackup Bring the data from a backup. Gets the same as
 *   `onStart`, with nothing on the accounts: books to be in until the backup replaces them.
 * @param {function(): void} onDone She is back where she started; the app can be shown.
 */
const Tour = ({
  language, t, hasSetup, isReplay = false, opensOnSetup = false, ownCurrency, corner, onStart, onSample, onBackup, onDone,
}) => {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const fontScale = Math.min(MAX_FONT_SCALE, Math.max(1, window.fontScale || 1));

  const pages = useMemo(() => (hasSetup ? [...STORY, SETUP, FINALE] : STORY), [hasSetup]);
  // The last page a swipe can reach.
  const last = hasSetup ? pages.indexOf(SETUP) : pages.length - 1;
  const [page, setPage] = useState(opensOnSetup ? last : 0);
  const name = pages[page];

  const layout = useMemo(() => tourLayout({
    width: window.width, height: window.height, top: insets.top, bottom: insets.bottom, fontScale,
  }), [window.width, window.height, insets.top, insets.bottom, fontScale]);
  const hello = useMemo(() => helloLayout(layout, fontScale), [layout, fontScale]);
  const [days] = useState(() => daysInMonth());
  const ahead = useMemo(() => aheadLayout(layout, days), [layout, days]);
  const plan = useMemo(() => planLayout(layout), [layout]);

  const [currency, setCurrency] = useState(() => ownCurrency ?? guessCurrency());
  const [purchase, setPurchase] = useState(null);
  const [isDemo, setIsDemo] = useState(false);
  const [balances, setBalances] = useState({ card: '', cash: '' });
  const [activeBox, setActiveBox] = useState(SETUP_ACCOUNTS[0].id);
  const [isCurrencyOpen, setIsCurrencyOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [isOpened, setIsOpened] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  // ------------------------------------------------------------ Penny

  const progress = useSharedValue(page);
  const pose = usePennyPose();
  // Only the first time she is seen, and not when the pages are drawn again.
  const [isArriving, setIsArriving] = useState(!isReplay && !opensOnSetup && !reduced);
  const home = useSharedValue(isArriving ? 1 : 0);
  const homeTurn = useSharedValue(0);
  const chrome = useSharedValue(isArriving ? 0 : 1);
  // Without an arrival the page has the app under it a moment before.
  const veil = useSharedValue(opensOnSetup ? 0 : 1);
  const pennyVeil = useSharedValue(1);
  const flip = useSharedValue(0);

  useEffect(() => {
    if (opensOnSetup) veil.value = withTiming(1, { duration: JUMP_IN_MS });
    if (reduced) return undefined;
    if (isArriving) {
      hop(pose, ARRIVE_HOP_AT);
      home.value = withDelay(ARRIVE_MOVE_AT, withTiming(0, { duration: ARRIVE_MOVE_MS, easing: TURN_EASING }));
      chrome.value = withDelay(ARRIVE_WORDS_AT, withTiming(1, { duration: WORDS_MS }));
    }
    idle(pose, isArriving ? ARRIVE_HOP_AT + HOP_LENGTH : 0);
    return () => freeze(pose);
    // Once, whatever changes under it: she does not arrive twice.
  }, []);

  const cheer = useCallback((delay = 0) => {
    if (!reduced) hop(pose, delay);
  }, [pose, reduced]);
  const cheerNow = useCallback(() => cheer(), [cheer]);

  // ------------------------------------------------------------ Pages

  const arriveAt = useCallback((target) => {
    setPage(target);
    setIsDemo(false);
    if (target > 0) setIsArriving(false);
  }, []);

  const goTo = useCallback((target) => {
    arriveAt(target);
    progress.value = withTiming(target, { duration: TURN_MS, easing: TURN_EASING });
  }, [arriveAt, progress]);

  const jumpTo = useCallback((target) => {
    const land = () => {
      progress.value = target;
      arriveAt(target);
      veil.value = withTiming(1, { duration: JUMP_IN_MS });
      pennyVeil.value = withTiming(1, { duration: JUMP_IN_MS });
    };
    pennyVeil.value = withTiming(0, { duration: JUMP_OUT_MS });
    veil.value = withTiming(0, { duration: JUMP_OUT_MS }, (isFinished) => {
      if (isFinished) runOnJS(land)();
    });
  }, [arriveAt, progress, veil, pennyVeil]);

  const canSwipe = !isBusy && name !== FINALE;
  const swipedFrom = useSharedValue(0);
  const pager = useMemo(() => Gesture.Pan()
    .enabled(canSwipe)
    .activeOffsetX([-14, 14])
    .failOffsetY([-18, 18])
    .onStart(() => {
      cancelAnimation(progress);
      swipedFrom.value = progress.value;
    })
    .onUpdate(({ translationX }) => {
      progress.value = clampWithRubberband(swipedFrom.value - translationX / layout.width, 0, last, 1);
    })
    .onEnd(({ translationX, velocityX }) => {
      const target = swipePageTarget(Math.round(swipedFrom.value), translationX, velocityX, last);
      progress.value = withSpring(target, { ...SPRING_SETTLE, velocity: -velocityX / layout.width });
      runOnJS(arriveAt)(target);
    }), [canSwipe, progress, swipedFrom, layout.width, last, arriveAt]);

  const aheadRoll = usePennyRoll({
    stepWidth: ahead.dayWidth,
    // Counted from the first day, which is where the line starts.
    start: TODAY - 1,
    first: 0,
    last: days - 1,
    radius: ahead.radius,
    track: ahead.track,
    isCurrent: name === 'ahead',
    pager,
  });
  const planRoll = usePennyRoll({
    stepWidth: plan.stepWidth,
    start: PLAN_FIXED_STEPS + PLAN_START,
    first: PLAN_FIXED_STEPS + PLAN_LEAST,
    last: PLAN_FIXED_STEPS + PLAN_MOST,
    radius: plan.radius,
    isCurrent: name === 'plan',
    pager,
  });
  const rides = useMemo(() => [
    { page: STORY.indexOf('ahead'), ...aheadRoll.ride },
    { page: STORY.indexOf('plan'), ...planRoll.ride },
  ], [aheadRoll.ride, planRoll.ride]);

  const spots = useMemo(() => pages.map((key) => ({
    hello: hello.penny,
    record: perchedOn(layout.stage),
    bank: perchedOn(bankLayout(layout).ledger),
    ahead: ahead.spot,
    plan: plan.spot,
    [SETUP]: perchedOn(layout.stage),
    [FINALE]: hello.penny,
  }[key])), [pages, hello, layout, ahead, plan]);
  const splash = useMemo(() => splashSpot(layout), [layout]);

  // ------------------------------------------------------------ The user's data

  const changeCurrency = useCallback((next) => {
    const decimals = Currency.getDecimalPlaces(next);
    setCurrency(next);
    setBalances((current) => Object.fromEntries(
      Object.entries(current).map(([id, amount]) => [id, fitAmount(amount, decimals)]),
    ));
    setPurchase((current) => {
      if (!current) return null;
      const amount = current.isExample ? exampleAmount(next, 1) : fitAmount(current.amount, decimals);
      // Half a dollar is no whole yen, and a purchase of nothing is not one to keep.
      return isZeroAmount(amount) ? null : { ...current, amount };
    });
  }, []);
  const openCurrencies = useCallback(() => setIsCurrencyOpen(true), []);
  // The guess first, then the order of the app's own list.
  const guessedRef = useRef(currency);
  const currencyOptions = useMemo(() => (
    [guessedRef.current, ...Object.keys(currencies).filter((code) => code !== guessedRef.current)].map((code) => ({
      id: code, mark: Currency.getCurrencySymbol(code), name: code, note: getCurrencyName(t, code),
    }))
  ), [t]);

  const record = useCallback((made) => {
    setPurchase(made);
    setIsDemo(false);
    cheer(180);
  }, [cheer]);

  const typeBalance = useCallback((id, change) => {
    setBalances((current) => ({ ...current, [id]: change(current[id]) }));
  }, []);

  // ------------------------------------------------------------ The way out

  const leave = useCallback(() => {
    if (isReplay || reduced) {
      onDone();
      return;
    }
    setIsLeaving(true);
    const isFlipped = name === FINALE;
    const delay = isFlipped ? FLIP_BACK_MS : 0;
    if (isFlipped) flip.value = withTiming(0, { duration: FLIP_BACK_MS, easing: TURN_EASING });
    settle(pose, FLIP_BACK_MS);
    chrome.value = withTiming(0, { duration: JUMP_IN_MS });
    veil.value = withDelay(delay, withTiming(0, { duration: JUMP_IN_MS }));
    homeTurn.value = withDelay(delay, withTiming(isFlipped ? 0 : -360, { duration: LEAVE_MS, easing: TURN_EASING }));
    home.value = withDelay(delay, withTiming(1, { duration: LEAVE_MS, easing: TURN_EASING }, (isFinished) => {
      if (isFinished) runOnJS(onDone)();
    }));
  }, [isReplay, reduced, onDone, name, flip, pose, chrome, veil, homeTurn, home]);

  /** Runs one of the ways to open the books; a failure leaves the user where they were. */
  const open = useCallback(async (books) => {
    setIsBusy(true);
    setHasFailed(false);
    try {
      await books();
      return true;
    } catch (error) {
      console.error('Could not set the app up:', error);
      haptics.error();
      setHasFailed(true);
      return false;
    } finally {
      setIsBusy(false);
    }
  }, []);

  const accountsWith = useCallback((balanceOf) => (
    SETUP_ACCOUNTS.map(({ id, nameKey }) => ({ name: t(nameKey), balance: balanceOf(id) }))
  ), [t]);

  const start = useCallback(async () => {
    const setup = pages.indexOf(SETUP);
    goTo(pages.indexOf(FINALE));
    const isSaved = await open(() => Promise.all([
      onStart({
        currency,
        accounts: accountsWith((id) => typedAmountValue(balances[id])),
        purchase: purchase && !purchase.isExample
          ? { amount: purchase.amount, categoryId: purchase.category.id }
          : null,
      }),
      // She gets to the middle first, however quick the database is.
      wait(reduced ? 0 : TURN_MS + 160),
    ]));
    if (!isSaved) {
      goTo(setup);
      return;
    }
    setIsOpened(true);
    flip.value = withSpring(1, FLIP_SPRING);
  }, [pages, goTo, open, onStart, currency, accountsWith, balances, purchase, reduced, flip]);

  const lookAround = useCallback(async () => {
    if (await open(onSample)) leave();
  }, [open, onSample, leave]);
  const restore = useCallback(async () => {
    const empty = { currency, accounts: accountsWith(() => '0'), purchase: null };
    if (await open(() => onBackup(empty))) leave();
  }, [open, onBackup, currency, accountsWith, leave]);

  const skip = useCallback(() => {
    if (hasSetup) jumpTo(last);
    else leave();
  }, [hasSetup, jumpTo, last, leave]);

  const next = useCallback(() => {
    haptics.tapLight();
    if (name === SETUP) start();
    else if (page === last) leave();
    else goTo(page + 1);
  }, [name, page, last, start, leave, goTo]);

  useEffect(() => {
    const goBack = () => {
      if (isBusy || isLeaving) return true;
      if (name === FINALE) leave();
      else if (page > 0) goTo(page - 1);
      else if (isReplay) onDone();
      else return false;
      return true;
    };
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  }, [isBusy, isLeaving, name, page, isReplay, leave, goTo, onDone]);

  // ------------------------------------------------------------ What is on screen

  const chromeStyle = useAnimatedStyle(() => ({
    // On the finale there is nothing left to steer.
    opacity: chrome.value * Math.min(1, Math.max(0, last + 1 - progress.value)),
    transform: [{ translateY: (1 - chrome.value) * 18 }],
  }));
  const helloWordsStyle = useAnimatedStyle(() => ({
    opacity: chrome.value,
    transform: [{ translateY: (1 - chrome.value) * 18 }],
  }));
  const veilStyle = useAnimatedStyle(() => ({ opacity: veil.value }));

  const wordsOf = (key) => {
    if (key === 'hello') {
      return (
        <Animated.View style={[styles.layer, layout.screen, helloWordsStyle]} pointerEvents="none">
          <HelloWords hello={hello} t={t} />
        </Animated.View>
      );
    }
    if (key === FINALE) return null;
    let title = t(WORDS[key].title);
    let body = t(WORDS[key].body);
    if (key === 'record' && purchase) {
      const isQuick = purchase.seconds !== null && purchase.seconds <= QUICK_RECORD_S;
      title = isQuick ? t('tour_record_done_in').replace('{seconds}', String(purchase.seconds)) : t('tour_record_done');
      body = t(isQuick ? 'tour_record_done_in_body' : 'tour_record_done_body');
    } else if (key === 'ahead' && aheadRoll.step === days - 1) {
      body = t('tour_ahead_done').replace('{amount}', aheadAmount(1, currency, language));
    } else if (key === 'plan' && planRoll.isTouched) {
      body = t('tour_plan_done');
    }
    return (
      <TourWords
        layout={layout}
        title={title}
        body={body}
        error={key === SETUP && hasFailed ? t('tour_setup_error') : undefined}
        isPerched={key === 'record' || key === SETUP}
      />
    );
  };

  const stageOf = (key) => {
    const shared = { layout, currency, language, t };
    switch (key) {
    case 'hello':
      return (
        <HelloStage
          hello={hello}
          width={layout.width}
          currency={currency}
          language={language}
          progress={progress}
          startsAt={isArriving ? ARRIVE_MEMORIES_AT : null}
        />
      );
    case 'record':
      return (
        <RecordStage
          {...shared}
          purchase={purchase}
          isExample={!hasSetup}
          isDemo={isDemo}
          onRecord={record}
          onCurrencyPress={openCurrencies}
        />
      );
    case 'bank':
      return <BankStage {...shared} isCurrent={name === 'bank'} purchase={purchase} onLand={cheerNow} />;
    case 'ahead':
      return <AheadStage {...shared} ahead={ahead} roll={aheadRoll} />;
    case 'plan':
      return <PlanStage {...shared} plan={plan} roll={planRoll} />;
    case SETUP:
      return (
        <SetupStage
          {...shared}
          balances={balances}
          active={activeBox}
          onType={typeBalance}
          onActivate={setActiveBox}
          onCurrencyPress={openCurrencies}
        />
      );
    default:
      return (
        <TourFinale
          layout={layout}
          hello={hello}
          pose={pose}
          flip={flip}
          isOpen={isOpened}
          isLeaving={isLeaving}
          icon={(purchase ?? { category: COFFEE }).category.icon}
          hasRecord={Boolean(purchase) && !purchase.isExample}
          t={t}
          onDone={leave}
        />
      );
    }
  };

  const nextLabel = () => {
    if (name === SETUP) return t('tour_start');
    if (page === last) return t('tour_got_it');
    return t(name === 'hello' ? 'tour_show_me' : 'tour_next');
  };
  // An outline until the page's own thing has been done. It works all the same.
  const isQuiet = (name === 'record' && !purchase)
    || (name === 'ahead' && !aheadRoll.isTouched)
    || (name === 'plan' && !planRoll.isTouched);

  const links = {
    hello: !isReplay && <TourLink label={t('tour_skip_tour')} onPress={skip} testID="tour-skip-all" />,
    record: purchase
      ? <TourLink label={t('undo')} onPress={() => setPurchase(null)} testID="tour-undo" />
      : <TourLink label={t('tour_record_example')} onPress={() => setIsDemo(true)} testID="tour-example" />,
    [SETUP]: (
      <>
        <TourLink label={t('tour_sample')} onPress={lookAround} style={styles.half} testID="tour-sample" />
        <TourLink label={t('tour_backup')} onPress={restore} style={styles.half} testID="tour-backup" />
      </>
    ),
  };
  const isStory = page > 0 && name !== SETUP;
  const hasCorner = page === 0 || (opensOnSetup && name === SETUP);

  return (
    <GestureDetector gesture={pager}>
      <View style={styles.tour} collapsable={false} testID="tour">
        <StatusBar barStyle="light-content" />
        <Animated.View style={[styles.layer, layout.screen, veilStyle]} pointerEvents={isLeaving ? 'none' : 'box-none'}>
          {pages.map((key, index) => (Math.abs(index - page) <= 1 ? (
            <TourPage key={key} index={index} progress={progress} layout={layout} isCurrent={index === page} words={wordsOf(key)}>
              {stageOf(key)}
            </TourPage>
          ) : null))}
        </Animated.View>
        <TourPenny
          spots={spots}
          splash={splash}
          progress={progress}
          home={home}
          homeTurn={homeTurn}
          rides={rides}
          pose={pose}
          veil={pennyVeil}
          flip={flip}
        />
        <Animated.View
          style={[styles.layer, layout.screen, chromeStyle]}
          pointerEvents={isBusy || isLeaving || name === FINALE ? 'none' : 'box-none'}
          importantForAccessibility={name === FINALE ? 'no-hide-descendants' : 'auto'}
        >
          <TourBar
            layout={layout}
            onBack={page > 0 ? () => goTo(page - 1) : undefined}
            backLabel={t('back')}
            // They count the steps to the end, and whoever starts there has none to go.
            dots={opensOnSetup ? null : <TourDots pageCount={last + 1} page={Math.min(page, last)} progress={progress} />}
            end={isStory ? <TourLink label={t('tour_skip')} onPress={skip} testID="tour-skip" /> : (hasCorner && corner)}
          />
          <View style={[styles.footer, layout.footer]} pointerEvents="box-none">
            <TourButton label={nextLabel()} isQuiet={isQuiet} disabled={isBusy} onPress={next} testID="tour-next" />
            <View style={styles.links} pointerEvents="box-none">{links[name]}</View>
          </View>
        </Animated.View>
        <TourSheet
          visible={isCurrencyOpen}
          title={t('select_currency')}
          options={currencyOptions}
          selected={currency}
          onSelect={changeCurrency}
          onClose={() => setIsCurrencyOpen(false)}
          testIDPrefix="tour-currencies"
        />
      </View>
    </GestureDetector>
  );
};

Tour.propTypes = {
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
  hasSetup: PropTypes.bool.isRequired,
  isReplay: PropTypes.bool,
  opensOnSetup: PropTypes.bool,
  ownCurrency: PropTypes.string,
  corner: PropTypes.node,
  onStart: PropTypes.func,
  onSample: PropTypes.func,
  onBackup: PropTypes.func,
  onDone: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  footer: {
    position: 'absolute',
  },
  half: {
    flex: 1,
  },
  layer: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
  links: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  tour: {
    backgroundColor: NAVY,
    flex: 1,
    overflow: 'hidden',
  },
});

export default Tour;
