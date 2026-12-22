import React, { useMemo } from 'react';
import PropTypes from 'prop-types';
import { Paragraph, Skia } from '@shopify/react-native-skia';

const LABEL_FONT_SIZE = 11;
// Clear space kept between the text and any line of the chart.
const LABEL_GAP = 5;

const isDrawn = (point) => point != null && Number.isFinite(point.x) && Number.isFinite(point.y);

// Highest and lowest y a line reaches between two x's, or null where it does not
// run. The line is taken as straight between its points: its smoothing never
// overshoots them (monotoneX), so this is close enough for a label with a gap.
const verticalSpan = (points, left, right) => {
  const ys = [];
  points.forEach((a, i) => {
    if (a.x >= left && a.x <= right) ys.push(a.y);
    const b = points[i + 1];
    if (!b || b.x <= a.x) return;
    [left, right].forEach((x) => {
      if (x > a.x && x < b.x) ys.push(a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
    });
  });
  return ys.length ? { top: Math.min(...ys), bottom: Math.max(...ys) } : null;
};

/**
 * Where the word "forecast" goes: beside the dashed line, above it if there is
 * room, else below, at its right end, middle or left, whichever is the first to
 * keep clear of every line. Null when the dashes are shorter than the word (the
 * month's last days) or no spot is free: a label across a line is worse than none.
 *
 * @param {Array<{x: number, y: number}>} forecast the dashed line's points
 * @param {Array<Array<{x: number, y: number}>>} others the other lines' points
 * @param {{width: number, height: number}} size the label's
 * @param {{left: number, right: number, top: number, bottom: number}} bounds the plot's
 * @returns {{x: number, y: number}|null} the label's top left corner
 */
export const placeForecastLabel = (forecast, others, size, bounds) => {
  const line = (forecast || []).filter(isDrawn);
  if (line.length < 2 || !(size.width > 0)) return null;
  const start = Math.max(line[0].x, bounds.left);
  const end = Math.min(line[line.length - 1].x, bounds.right);
  const room = end - start - size.width;
  if (room < 0) return null;

  const rest = others.map((points) => (points || []).filter(isDrawn));
  const columns = [end - size.width, start + room / 2, start].map((x) => ({
    x,
    span: verticalSpan(line, x, x + size.width),
  }));
  const spots = [
    ...columns.map(({ x, span }) => ({ x, y: span.top - LABEL_GAP - size.height })),
    ...columns.map(({ x, span }) => ({ x, y: span.bottom + LABEL_GAP })),
  ];
  return spots.find(({ x, y }) => (
    y >= bounds.top
    && y + size.height <= bounds.bottom
    && rest.every((points) => {
      const other = verticalSpan(points, x, x + size.width);
      return !other || other.bottom < y - LABEL_GAP || other.top > y + size.height + LABEL_GAP;
    })
  )) || null;
};

/**
 * Names the dashed line on the chart itself. A Skia paragraph rather than the
 * axes' plain text: it falls back to the system's fonts for the scripts the axis
 * font has no glyphs for (Armenian, Chinese, Japanese, Korean).
 */
const ForecastLabel = ({ text, color, forecast, others, bounds }) => {
  const label = useMemo(() => {
    try {
      const paragraph = Skia.ParagraphBuilder.Make()
        .pushStyle({ color: Skia.Color(color), fontSize: LABEL_FONT_SIZE })
        .addText(text)
        .build();
      paragraph.layout(1000);
      return { paragraph, width: Math.ceil(paragraph.getLongestLine()), height: paragraph.getHeight() };
    } catch {
      return null;
    }
  }, [text, color]);

  const place = label && placeForecastLabel(forecast, others, label, bounds);
  if (!place) return null;
  // One spare unit, so rounding never wraps the word.
  return <Paragraph paragraph={label.paragraph} x={place.x} y={place.y} width={label.width + 1} />;
};

ForecastLabel.propTypes = {
  bounds: PropTypes.shape({
    bottom: PropTypes.number,
    left: PropTypes.number,
    right: PropTypes.number,
    top: PropTypes.number,
  }).isRequired,
  color: PropTypes.string.isRequired,
  forecast: PropTypes.array,
  others: PropTypes.array.isRequired,
  text: PropTypes.string.isRequired,
};

export default ForecastLabel;
