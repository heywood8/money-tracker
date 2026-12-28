import React, { useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { Keyboard, ScrollView, TextInput } from 'react-native';
import PropTypes from 'prop-types';
import { SPACING } from '../styles/designTokens';
import { isFieldInView, locateFocusedField, offsetToReveal } from '../utils/focusedField';

// How long the layout has to stay still before the field is looked for: the room for
// the form changes on every frame while the keyboard comes up.
const SETTLE_MS = 60;

/**
 * The ScrollView of a form: the field being typed into stays in view when the keyboard
 * takes room from the form, or when something that grows above pushes the field down.
 *
 * Android does the first by itself, but only for a field that was still on the screen
 * a frame before. When frames drop, the form shrinks in large steps, the field falls
 * out between two of them and stays behind the keyboard.
 *
 * A field that the user has scrolled away from is left where it is.
 */
export default function FormScrollView({
  ref = null,
  onLayout = null,
  onContentSizeChange = null,
  children = null,
  ...props
}) {
  const scrollRef = useRef(null);
  useImperativeHandle(ref, () => scrollRef.current, []);

  const viewportRef = useRef(0);
  const offsetRef = useRef(0);
  const leftFieldRef = useRef(null);
  const timerRef = useRef(null);

  const locate = useCallback((onFound) => {
    locateFocusedField(scrollRef.current?.getInnerViewRef?.(), onFound);
  }, []);

  const scheduleReveal = useCallback(() => {
    if (!Keyboard.isVisible()) return;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      locate(({ field, y, height }) => {
        if (field === leftFieldRef.current) return;
        const target = offsetToReveal({
          y, height, offset: offsetRef.current, viewport: viewportRef.current, margin: SPACING.xl,
        });
        if (target !== null) scrollRef.current?.scrollTo({ y: target, animated: true });
      });
    }, SETTLE_MS);
  }, [locate]);

  useEffect(() => {
    // The same field tapped again after the keyboard was put away: it kept the focus,
    // so nothing else tells that the user is back at it.
    const showSub = Keyboard.addListener('keyboardDidShow', () => { leftFieldRef.current = null; });
    return () => {
      showSub.remove();
      clearTimeout(timerRef.current);
    };
  }, []);

  const handleLayout = useCallback((event) => {
    const { height } = event.nativeEvent.layout;
    const isShorter = height < viewportRef.current;
    viewportRef.current = height;
    if (isShorter) scheduleReveal();
    onLayout?.(event);
  }, [onLayout, scheduleReveal]);

  const handleContentSizeChange = useCallback((width, height) => {
    scheduleReveal();
    onContentSizeChange?.(width, height);
  }, [onContentSizeChange, scheduleReveal]);

  const handleScroll = useCallback((event) => {
    offsetRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const handleDragStart = useCallback(() => {
    clearTimeout(timerRef.current);
    leftFieldRef.current = TextInput.State?.currentlyFocusedInput?.() ?? null;
  }, []);

  // A drag that ends with the field still in view has not left it.
  const handleDragEnd = useCallback((event) => {
    handleScroll(event);
    if (!leftFieldRef.current) return;
    locate(({ y, height }) => {
      if (isFieldInView({ y, height, offset: offsetRef.current, viewport: viewportRef.current })) {
        leftFieldRef.current = null;
      }
    });
  }, [handleScroll, locate]);

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      {...props}
      ref={scrollRef}
      onLayout={handleLayout}
      onContentSizeChange={handleContentSizeChange}
      onScroll={handleScroll}
      onScrollBeginDrag={handleDragStart}
      onScrollEndDrag={handleDragEnd}
      onMomentumScrollEnd={handleDragEnd}
    >
      {children}
    </ScrollView>
  );
}

FormScrollView.propTypes = {
  ref: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
  onLayout: PropTypes.func,
  onContentSizeChange: PropTypes.func,
  children: PropTypes.node,
};
