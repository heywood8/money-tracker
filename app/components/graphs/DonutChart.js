import React, { useMemo, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Pressable, Text, View, StyleSheet } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, useDerivedValue, withTiming, withDelay, interpolate, runOnUI, Easing } from 'react-native-reanimated';
import { Canvas, FillType, PaintStyle, Picture, Skia, TileMode, createPicture, vec } from '@shopify/react-native-skia';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { inkOn } from '../../styles/chartPalette';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import * as Currency from '../../services/currency';
import * as haptics from '../../services/haptics';
import { FONT_SIZE, FONT_WEIGHT } from '../../styles/designTokens';
import { AMOUNT_TEXT } from '../../styles/componentStyles';
import { sliceKey } from '../../utils/chartSlices';
import {
  CENTER, CHART_SIZE, HOLE_RADIUS, RING_RADIUS,
  buildRing, iconPlace, pairRings, ringAt, sliceGradient, sliceOpacity, sliceShift, tapTarget,
} from '../../utils/donutRing';

export const ICON_SIZE = 14;

// Slice fill fades towards the rim (`CC` is the hex alpha suffix, 80%). Kept
// shallow on purpose: a deeper fade drifts the slice away from the solid swatch
// the legend shows for the same category, which is the one thing tying a slice
// to its name.
const SLICE_FADE_ALPHA = 'CC';
const INSET_WIDTH = 2;

// The picked slice reaches a hair past the box, so the canvas is larger than it.
const BLEED = 4;
const CANVAS_SIZE = CHART_SIZE + BLEED * 2;

// The donut spins up into place rather than snapping in, on the UI thread and
// for the cost of one transform.
export const INTRO_DURATION = 460;
export const INTRO_SCALE_FROM = 0.86;
export const INTRO_ROTATION_FROM = -14;

// New figures: the slices grow and shrink from the old ones. The legend's rows
// move for as long (CustomLegend).
export const MORPH_DURATION = 320;
export const PICK_DURATION = 220;
// How many times a ring at rest is drawn after it mounts, and over how long (see `beat`).
const REST_DRAWS = 8;
const REST_DRAWS_DURATION = 400;
const CENTER_FADE_DURATION = 180;

// The hole does not grow with the system font.
const MAX_FONT_SCALE = 1.2;

const slicePath = (slice) => {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  if (slice.sweep >= 359.9) {
    // An arc of 360° is empty; the only slice there is, is a ring.
    builder.addCircle(CENTER, CENTER, RING_RADIUS);
    builder.addCircle(CENTER, CENTER, HOLE_RADIUS);
    builder.setFillType(FillType.EvenOdd);
    return builder.build();
  }
  const box = (radius) => Skia.XYWHRect(CENTER - radius, CENTER - radius, radius * 2, radius * 2);
  builder.arcToOval(box(RING_RADIUS), slice.start, slice.sweep, true);
  builder.arcToOval(box(HOLE_RADIUS), slice.start + slice.sweep, -slice.sweep, false);
  builder.close();
  return builder.build();
};

const drawRing = (canvas, slices, insetColor) => {
  'worklet';
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  const inset = Skia.Paint();
  inset.setAntiAlias(true);
  inset.setStyle(PaintStyle.Stroke);
  inset.setStrokeWidth(INSET_WIDTH);
  if (insetColor) inset.setColor(Skia.Color(insetColor));

  // The picked slice goes last: it overlaps its neighbours' edges on its way out.
  const order = slices.filter((slice) => slice.out === 0).concat(slices.filter((slice) => slice.out > 0));
  canvas.save();
  canvas.translate(BLEED, BLEED);
  order.forEach((slice) => {
    const path = slicePath(slice);
    const { start, end } = sliceGradient(slice);
    const shift = sliceShift(slice);
    fill.setShader(Skia.Shader.MakeLinearGradient(
      vec(start.x, start.y),
      vec(end.x, end.y),
      [Skia.Color(slice.color), Skia.Color(`${slice.color}${SLICE_FADE_ALPHA}`)],
      [0, 1],
      TileMode.Clamp,
    ));
    fill.setAlphaf(sliceOpacity(slice));
    canvas.save();
    canvas.translate(shift.x, shift.y);
    canvas.drawPath(path, fill);
    if (insetColor && slices.length > 1) canvas.drawPath(path, inset);
    canvas.restore();
  });
  canvas.restore();
};

// A category's glyph, riding on its slice.
const SliceIcon = ({ slices, itemKey, icon, color }) => {
  const place = useAnimatedStyle(() => {
    const { x, y, opacity } = iconPlace(slices.value.find((slice) => slice.key === itemKey));
    return {
      opacity,
      transform: [{ translateX: x - ICON_SIZE / 2 }, { translateY: y - ICON_SIZE / 2 }],
    };
  });
  return (
    <Animated.View testID={`icon-${icon}`} pointerEvents="none" style={[styles.icon, place]}>
      {/* Ink follows the slice: white on the yellow slot measures ~1.4:1,
          which is not a readable glyph. */}
      <Icon name={icon} size={ICON_SIZE} color={inkOn(color)} />
    </Animated.View>
  );
};

SliceIcon.propTypes = {
  slices: PropTypes.shape({ value: PropTypes.array }).isRequired,
  itemKey: PropTypes.string.isRequired,
  icon: PropTypes.string.isRequired,
  color: PropTypes.string.isRequired,
};

// Fades in as it mounts. Keyed by what it says, so a new text is never on screen
// in full before its fade starts. One that comes with the donut itself does not fade.
const CenterText = ({ fades, children }) => {
  const appear = useSharedValue(fades ? 0 : 1);
  const fadesRef = useRef(fades);
  useEffect(() => {
    if (fadesRef.current) appear.value = withTiming(1, { duration: CENTER_FADE_DURATION });
  }, [appear]);
  const appearStyle = useAnimatedStyle(() => ({ opacity: appear.value }));
  return (
    <Animated.View testID="donut-center" pointerEvents="none" style={[styles.center, appearStyle]}>
      {children}
    </Animated.View>
  );
};

CenterText.propTypes = { fades: PropTypes.bool, children: PropTypes.node };

// What stands in the hole: the picked category, or how the period compares with
// the one before it. The total is not repeated here, the tab above says it.
const DonutCenter = ({ picked, comparison, currency, language, hideBalances, colors, fades }) => {
  if (!picked && !comparison) return null;
  const muted = [styles.centerText, { color: colors.mutedText }];
  return (
    <CenterText key={picked ? picked.key : `${comparison.change}|${comparison.period}`} fades={fades}>
      {picked ? (
        <>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={muted} numberOfLines={1}>{picked.name}</Text>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={[styles.centerAmount, { color: colors.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {hideBalances ? '••••' : Currency.formatMoney(picked.amount, currency, { language, compact: true })}
          </Text>
          <View style={styles.centerRow}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={muted}>{`${picked.percent}%`}</Text>
            {/* The hole opens the category, like its legend row. */}
            {picked.canOpen ? <Icon name="chevron-right" size={ICON_SIZE} color={colors.mutedText} /> : null}
          </View>
        </>
      ) : (
        <>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={[styles.centerChange, { color: colors.text }]}
            numberOfLines={1}
          >
            {comparison.change}
          </Text>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={muted}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {comparison.period}
          </Text>
        </>
      )}
    </CenterText>
  );
};

DonutCenter.propTypes = {
  picked: PropTypes.shape({
    key: PropTypes.string.isRequired,
    name: PropTypes.string,
    amount: PropTypes.number.isRequired,
    percent: PropTypes.number.isRequired,
    canOpen: PropTypes.bool,
  }),
  comparison: PropTypes.shape({ change: PropTypes.string, period: PropTypes.string }),
  currency: PropTypes.string,
  language: PropTypes.string,
  hideBalances: PropTypes.bool,
  colors: PropTypes.object.isRequired,
  fades: PropTypes.bool,
};

/**
 * The donut of the Graphs tab.
 *
 * A tap on a slice picks it: it moves out, the others fade, and the hole names
 * it. A tap on it again, or past the ring, lets it go; a tap on the hole opens
 * the picked category. What is picked belongs to the host, which marks the same
 * category in the legend.
 *
 * Slices are drawn here rather than by Victory Native, whose pie cannot animate
 * from one set of figures to the next.
 */
const DonutChart = ({
  data, colors = {}, insetColor, introKey = 0, introDelay = 0, title = null, currency = null, language,
  pickedKey = null, onPick, onOpen, comparison = null,
}) => {
  const hideBalances = !!useDisplaySettings()?.hideBalances;
  const total = useMemo(() => data.reduce((sum, item) => sum + item.amount, 0), [data]);
  // What a screen reader says for the whole ring. The slices are not named one
  // by one: the legend beside it lists them.
  const label = useMemo(() => {
    if (!title) return undefined;
    const figures = [
      currency && !hideBalances ? Currency.formatMoney(total, currency, { language }) : null,
      comparison ? `${comparison.change} ${comparison.period}` : null,
    ].filter(Boolean).join(', ');
    return figures ? `${title}: ${figures}` : title;
  }, [title, currency, language, total, hideBalances, comparison]);

  const ring = useMemo(() => buildRing(data, pickedKey), [data, pickedKey]);
  const pairs = useSharedValue(pairRings(ring, ring));
  const progress = useSharedValue(1);
  const slices = useDerivedValue(() => ringAt(pairs.value, progress.value));
  // At rest from the start: a donut that mounts on screen slides in with its level of
  // the drill-down (DrillSlide), and a spin of its own on top would only take frames
  // from that.
  const intro = useSharedValue(1);
  const warmUp = useSharedValue(0);
  // Android shows a new canvas's first frame only when the next one is drawn, so a ring
  // drawn once stays blank until something else on the screen moves. It is drawn a few
  // times over instead, the first ones close together, and not on every frame: each
  // drawing is a buffer swap on the UI thread.
  const beat = useDerivedValue(() => Math.ceil(warmUp.value * REST_DRAWS));
  const drawAFewTimes = useCallback((duration) => {
    warmUp.value = 0;
    // Drawings, not motion: with animations off they are needed all the same.
    warmUp.value = withTiming(1, { duration, easing: Easing.out(Easing.quad), reduceMotion: 'never' });
  }, [warmUp]);
  useEffect(() => drawAFewTimes(REST_DRAWS_DURATION), [drawAFewTimes]);
  const picture = useDerivedValue(() => {
    const drawn = beat.value;
    return createPicture(
      (canvas) => {
        'worklet';
        if (drawn >= 0) drawRing(canvas, slices.value, insetColor);
      },
      { width: CANVAS_SIZE, height: CANVAS_SIZE },
    );
  }, [insetColor]);

  // From wherever the ring is now, a move still running included, to the new one.
  // With the commit and not after it: the legend's rows set off with theirs, and a
  // passive effect waits for whatever else the new period renders.
  const shown = useRef({ ring, data });
  useLayoutEffect(() => {
    if (shown.current.ring === ring) return;
    const duration = shown.current.data === data ? PICK_DURATION : MORPH_DURATION;
    shown.current = { ring, data };
    runOnUI((target, ms) => {
      'worklet';
      pairs.value = pairRings(ringAt(pairs.value, progress.value), target);
      progress.value = 0;
      progress.value = withTiming(1, { duration: ms, easing: Easing.out(Easing.cubic) });
    })(ring, duration);
  }, [ring, data, pairs, progress]);

  // Replays whenever introKey changes — the screen bumps it as a tab opens, so
  // the donut animates when it becomes visible, not when it silently mounts
  // behind a collapsed panel. introDelay holds it back until the chart it is
  // replacing has faded out, so the spin-up is never played to an empty seat.
  const played = useRef({ introKey, introDelay });
  useEffect(() => {
    if (played.current.introKey === introKey && played.current.introDelay === introDelay) return;
    played.current = { introKey, introDelay };
    // The canvas may be shown for the first time only now, long after it mounted.
    drawAFewTimes(introDelay + INTRO_DURATION);
    intro.value = 0;
    intro.value = withDelay(
      introDelay,
      withTiming(1, { duration: INTRO_DURATION, easing: Easing.out(Easing.cubic) }),
    );
  }, [introKey, introDelay, intro, drawAFewTimes]);

  const introStyle = useAnimatedStyle(() => ({
    opacity: intro.value,
    transform: [
      { scale: interpolate(intro.value, [0, 1], [INTRO_SCALE_FROM, 1]) },
      { rotate: `${interpolate(intro.value, [0, 1], [INTRO_ROTATION_FROM, 0])}deg` },
    ],
  }));

  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);

  const picked = useMemo(() => {
    const index = pickedKey === null ? -1 : data.findIndex((item, i) => sliceKey(item, i) === pickedKey);
    if (index === -1) return null;
    const { name, amount, categoryId } = data[index];
    return {
      key: pickedKey,
      name,
      amount,
      // Rounded the way the legend rounds it.
      percent: total > 0 ? Math.round((amount / total) * 100) : 0,
      canOpen: !!categoryId && !!onOpen,
      categoryId,
    };
  }, [data, pickedKey, total, onOpen]);

  const handlePress = useCallback(({ nativeEvent }) => {
    const { zone, key } = tapTarget(ring, nativeEvent.locationX, nativeEvent.locationY);
    if (zone === 'center') {
      if (picked?.canOpen) onOpen(picked.categoryId);
      return;
    }
    const next = key === pickedKey ? null : key;
    if (next === pickedKey) return;
    haptics.selection();
    onPick?.(next);
  }, [ring, picked, pickedKey, onPick, onOpen]);

  return (
    <Animated.View style={[styles.container, introStyle]}>
      <Pressable
        testID="donut-chart"
        style={styles.container}
        onPress={onPick ? handlePress : undefined}
        // One stop for a screen reader: grouped, the icon glyphs over the slices
        // are not read out as stray characters. What a tap here does, the legend
        // rows offer by name.
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
      >
        <Canvas style={styles.canvas} pointerEvents="none">
          <Picture picture={picture} />
        </Canvas>
        {/* On every slice, the narrow ones' transparent: a glyph then fades as its
            slice grows or narrows past the threshold. */}
        {data.map((item, index) => (
          item.icon ? (
            <SliceIcon
              key={sliceKey(item, index)}
              slices={slices}
              itemKey={sliceKey(item, index)}
              icon={item.icon}
              color={item.color}
            />
          ) : null
        ))}
        <DonutCenter
          picked={picked}
          comparison={comparison}
          currency={currency}
          language={language}
          hideBalances={hideBalances}
          colors={colors}
          fades={mounted.current}
        />
      </Pressable>
    </Animated.View>
  );
};

DonutChart.propTypes = {
  data: PropTypes.arrayOf(
    PropTypes.shape({
      name: PropTypes.string,
      amount: PropTypes.number.isRequired,
      color: PropTypes.string.isRequired,
      icon: PropTypes.string,
      categoryId: PropTypes.string,
      // The slice's place on the ring, the same for a category in every period.
      order: PropTypes.number,
    }),
  ).isRequired,
  // Text colours for the hole.
  colors: PropTypes.object,
  // Colour of the hairline drawn between slices; omit to draw none.
  insetColor: PropTypes.string,
  // Bump to replay the intro animation (e.g. when the owning tab is opened).
  introKey: PropTypes.number,
  // Milliseconds to hold the intro back, so it starts once the outgoing chart
  // has left rather than on top of it.
  introDelay: PropTypes.number,
  // Read out with the total, in `currency`, as the chart's name.
  title: PropTypes.string,
  currency: PropTypes.string,
  language: PropTypes.string,
  // The slice that stands out (see sliceKey), null for none.
  pickedKey: PropTypes.string,
  // Called with the tapped slice's key, or null to let the picked one go.
  // Without it the donut takes no taps.
  onPick: PropTypes.func,
  // Opens the picked category; called with its id.
  onOpen: PropTypes.func,
  // What the hole says while nothing is picked.
  comparison: PropTypes.shape({ change: PropTypes.string, period: PropTypes.string }),
};

const styles = StyleSheet.create({
  canvas: {
    height: CANVAS_SIZE,
    left: -BLEED,
    position: 'absolute',
    top: -BLEED,
    width: CANVAS_SIZE,
  },
  center: {
    alignItems: 'center',
    height: HOLE_RADIUS * 2,
    justifyContent: 'center',
    left: CENTER - HOLE_RADIUS,
    // Inside the circle, where its sides already come in.
    paddingHorizontal: 7,
    position: 'absolute',
    top: CENTER - HOLE_RADIUS,
    width: HOLE_RADIUS * 2,
  },
  centerAmount: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.row,
    fontWeight: FONT_WEIGHT.bold,
  },
  centerChange: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.lg,
    fontWeight: FONT_WEIGHT.bold,
  },
  centerRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  centerText: {
    fontSize: FONT_SIZE.caption,
    textAlign: 'center',
  },
  container: {
    height: CHART_SIZE,
    width: CHART_SIZE,
  },
  icon: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
});

export default DonutChart;
