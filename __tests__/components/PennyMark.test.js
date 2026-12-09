/**
 * Tests for PennyMark — Penny as layers that can move.
 *
 * The transforms are built on the UI thread from shared values, which the
 * globally mocked Reanimated (jest.setup.js) does not run. What is worth pinning
 * here is the structure the illusion rests on: the ponytail behind the coin, the
 * pivots, and one window for both layers so they register.
 */

import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { COIN_RADIUS } from '../../app/components/PennyFace';
import PennyMark from '../../app/components/startup/PennyMark';
import {
  MARK_VIEWBOX,
  groundOrigin,
  tailOrigin,
} from '../../app/components/startup/pennyPose';
import { BRAND } from '../../app/styles/semanticColors';

const shared = (value) => ({ value });

const draw = async (size = 200) => {
  const { toJSON } = await render(
    <PennyMark
      size={size}
      lift={shared(0)}
      bob={shared(0)}
      squash={shared(1)}
      tail={shared(0)}
      sway={shared(0)}
    />,
  );
  return toJSON();
};

// Every node of a rendered tree, depth first.
const flatten = (node) => (
  node && typeof node === 'object'
    ? [node, ...(node.children || []).flatMap(flatten)]
    : []
);

const byTestId = (tree, id) => flatten(tree).find((node) => node.props && node.props.testID === id);

describe('PennyMark', () => {
  it('draws at the size it is given', async () => {
    const tree = await draw(160);

    expect(StyleSheet.flatten(tree.props.style)).toMatchObject({ height: 160, width: 160 });
    flatten(tree).filter((node) => node.type === 'Svg').forEach((svg) => {
      expect(svg.props.width).toBe(160);
      expect(svg.props.height).toBe(160);
    });
  });

  it('draws both layers through the window the splash image is rendered through', async () => {
    const svgs = flatten(await draw()).filter((node) => node.type === 'Svg');
    const window = `${MARK_VIEWBOX.x} ${MARK_VIEWBOX.y} ${MARK_VIEWBOX.size} ${MARK_VIEWBOX.size}`;

    expect(svgs).toHaveLength(2);
    svgs.forEach((svg) => expect(svg.props.viewBox).toBe(window));
  });

  it('puts the ponytail behind the coin', async () => {
    const hop = byTestId(await draw(), 'penny-hop');
    const [tail, coin] = hop.children;

    // The tail's layer is the animated one; the coin is drawn after it, over
    // the tail's base.
    expect(tail.props.testID).toBe('penny-tail');
    const tailPaths = flatten(tail).filter((node) => node.type === 'Path');
    expect(tailPaths).toHaveLength(1);
    expect(tailPaths[0].props.fill).toBe(BRAND.faceAccent);
    expect(flatten(coin).some((node) => node.type === 'Circle' && node.props.r === COIN_RADIUS)).toBe(true);
    expect(flatten(tail).some((node) => node.type === 'Circle')).toBe(false);
  });

  it('squashes about the bottom of the coin and swings the tail from its base', async () => {
    const tree = await draw(200);
    const origin = (id) => StyleSheet.flatten(byTestId(tree, id).props.style).transformOrigin;

    expect(origin('penny-hop')).toEqual(groundOrigin(200));
    expect(origin('penny-tail')).toEqual(tailOrigin(200));
  });

  it('has no arm: no image, and nothing drawn but the ponytail and the coin', async () => {
    const nodes = flatten(await draw());

    expect(nodes.some((node) => node.type === 'Image')).toBe(false);
    // Two paths for the eyes, one for the smile, one for the ponytail.
    expect(nodes.filter((node) => node.type === 'Path')).toHaveLength(4);
  });

  it('is not a touch target', async () => {
    expect((await draw()).props.pointerEvents).toBe('none');
  });
});
