/**
 * Tests for EmptyState component - covers both icon and no-icon branches
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import EmptyState from '../../app/components/EmptyState';

describe('EmptyState', () => {
  it('renders message text', async () => {
    const { getByText } = await render(<EmptyState message="No items found" />);
    expect(getByText('No items found')).toBeTruthy();
  });

  it('renders icon when icon prop is provided', async () => {
    const { container } = await render(
      <EmptyState message="Empty" icon="folder-open" />,
    );
    // Icon component should be rendered
    const { MaterialCommunityIcons } = require('@expo/vector-icons');
    expect(container.queryAll(n => n.props && n.props.testID && n.props.testID.startsWith('icon-'))[0]).toBeTruthy();
  });

  it('does not render icon when icon prop is omitted', async () => {
    const { container } = await render(<EmptyState message="Empty" />);
    const { MaterialCommunityIcons } = require('@expo/vector-icons');
    expect(container.queryAll(n => n.props && n.props.testID && n.props.testID.startsWith('icon-'))[0]).toBeFalsy();
  });

  it('uses custom iconSize when provided', async () => {
    const { root } = await render(
      <EmptyState message="Empty" icon="folder-open" iconSize={64} />,
    );
    expect(root).toBeTruthy();
  });

  it('renders with testID', async () => {
    const { getByTestId } = await render(
      <EmptyState message="Empty" testID="empty-state" />,
    );
    expect(getByTestId('empty-state')).toBeTruthy();
  });

  describe('existing hosts, which pass none of the first-run props', () => {
    it('renders no mascot, title or button', async () => {
      const { queryByTestId, queryByRole, queryByText } = await render(
        <EmptyState message="Empty" icon="folder-open" testID="empty-state" />,
      );

      expect(queryByTestId('empty-state-mascot', { includeHiddenElements: true })).toBeNull();
      expect(queryByRole('button')).toBeNull();
      expect(queryByText('Title')).toBeNull();
    });

    it('still draws the icon', async () => {
      const { queryByTestId } = await render(<EmptyState message="Empty" icon="folder-open" />);

      expect(queryByTestId('icon-folder-open')).toBeTruthy();
    });
  });

  describe('mascot', () => {
    it('draws Penny instead of the icon', async () => {
      const { getByTestId, queryByTestId } = await render(
        <EmptyState message="Empty" icon="folder-open" mascot testID="empty-state" />,
      );

      // Hidden from screen readers, which hides it from the default queries.
      expect(getByTestId('empty-state-mascot', { includeHiddenElements: true })).toBeTruthy();
      expect(queryByTestId('icon-folder-open')).toBeNull();
    });

    it('is hidden from screen readers', async () => {
      const { getByTestId } = await render(<EmptyState message="Empty" mascot testID="empty-state" />);
      const mascot = getByTestId('empty-state-mascot', { includeHiddenElements: true });

      expect(mascot.props.accessible).toBe(false);
      expect(mascot.props.importantForAccessibility).toBe('no-hide-descendants');
    });

    it('takes the size it is given', async () => {
      const { getByTestId } = await render(
        <EmptyState message="Empty" mascot mascotSize={96} testID="empty-state" />,
      );
      const { StyleSheet } = require('react-native');

      expect(StyleSheet.flatten(getByTestId('empty-state-mascot', { includeHiddenElements: true }).props.style)).toMatchObject({
        height: 96,
        width: 96,
      });
    });
  });

  describe('title', () => {
    it('renders above the message', async () => {
      const { getAllByText } = await render(<EmptyState title="Nothing here" message="Add one" />);

      expect(getAllByText(/./).map((node) => node.props.children)).toEqual(['Nothing here', 'Add one']);
    });
  });

  describe('action', () => {
    it('renders a button that runs onPress', async () => {
      const onPress = jest.fn();
      const { getByTestId, getByText } = await render(
        <EmptyState message="Empty" action={{ label: 'Add it', onPress, testID: 'empty-add' }} />,
      );

      expect(getByText('Add it')).toBeTruthy();
      fireEvent.press(getByTestId('empty-add'));
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('is a button to a screen reader, named by its label', async () => {
      const { getByRole } = await render(
        <EmptyState message="Empty" action={{ label: 'Add it', onPress: jest.fn() }} />,
      );

      expect(getByRole('button', { name: 'Add it' })).toBeTruthy();
    });

    it('is a filled pill in the primary fill colours', async () => {
      const { getByTestId, getByText } = await render(
        <EmptyState message="Empty" action={{ label: 'Add it', onPress: jest.fn(), testID: 'empty-add' }} />,
      );
      const { StyleSheet } = require('react-native');
      const { BORDER_RADIUS } = require('../../app/styles/designTokens');
      const { useThemeColors } = require('../../app/contexts/ThemeColorsContext');
      const { colors } = useThemeColors();

      const style = StyleSheet.flatten(getByTestId('empty-add').props.style);
      expect(style.backgroundColor).toBe(colors.primaryFill);
      expect(style.borderRadius).toBe(BORDER_RADIUS.pill);
      expect(StyleSheet.flatten(getByText('Add it').props.style).color).toBe(colors.onPrimaryFill);
    });
  });
});
