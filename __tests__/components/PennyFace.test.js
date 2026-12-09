/**
 * Tests for PennyFace - the face-only mascot drawn from the logo concept.
 */

import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import PennyFace, { COIN_RADIUS } from '../../app/components/PennyFace';
import { BRAND } from '../../app/styles/semanticColors';

// Every node of a rendered tree, depth first.
const flatten = (node) => (
  node && typeof node === 'object'
    ? [node, ...(node.children || []).flatMap(flatten)]
    : []
);

// The mascot is hidden from screen readers, which hides it from the default
// queries too.
const HIDDEN = { includeHiddenElements: true };

describe('PennyFace', () => {
  it('takes the size it is given', async () => {
    const { getByTestId } = await render(<PennyFace size={80} testID="face" />);

    expect(StyleSheet.flatten(getByTestId('face', HIDDEN).props.style)).toMatchObject({ height: 80, width: 80 });
  });

  it('is decorative: hidden from screen readers', async () => {
    const { getByTestId } = await render(<PennyFace testID="face" />);
    const face = getByTestId('face', HIDDEN);

    expect(face.props.accessible).toBe(false);
    expect(face.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(face.props.accessibilityElementsHidden).toBe(true);
  });

  it('gives each face its own gradient id, so two on screen do not share one', async () => {
    const gradientId = (tree) => flatten(tree).find((node) => node.type === 'LinearGradient').props.id;
    const first = await render(<PennyFace />);
    const second = await render(<PennyFace />);

    expect(gradientId(first.toJSON())).not.toBe(gradientId(second.toJSON()));
  });

  it('draws the coin with the brand gradient and outline, and no background square', async () => {
    const { toJSON } = await render(<PennyFace />);
    const nodes = flatten(toJSON());

    // The concept sits on a navy square; the mascot must not bring it along.
    expect(nodes.map((node) => node.type)).not.toContain('Rect');

    const stops = nodes.filter((node) => node.type === 'Stop').map((node) => node.props.stopColor);
    expect(stops).toEqual([BRAND.faceCoinTop, BRAND.faceCoinBottom]);

    const coin = nodes.find((node) => node.type === 'Circle' && node.props.r === COIN_RADIUS);
    expect(coin.props.stroke).toBe(BRAND.faceInk);
    expect(coin.props.fill).toMatch(/^url\(#.+\)$/);
  });
});
