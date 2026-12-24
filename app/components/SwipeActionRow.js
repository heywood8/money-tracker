import React, { useCallback, useState } from 'react';
import PropTypes from 'prop-types';
import { Swipeable } from 'react-native-gesture-handler';

// The library's own default: how far a drag goes before the row takes it.
const DRAG_OFFSET = 10;

/**
 * A list row that a swipe to the left opens on one action, for a list inside a
 * panel that itself goes away on a swipe to the right.
 *
 * A closed row leaves rightward drags to the panel. An open one takes them, so the
 * swipe that opened it can be undone: otherwise it would close the panel instead.
 */
export default function SwipeActionRow({ renderAction, swipeRef = undefined, children }) {
  const [isOpen, setIsOpen] = useState(false);
  const handleWillOpen = useCallback(() => setIsOpen(true), []);
  const handleWillClose = useCallback(() => setIsOpen(false), []);

  return (
    <Swipeable
      ref={swipeRef}
      renderRightActions={renderAction}
      onSwipeableWillOpen={handleWillOpen}
      onSwipeableWillClose={handleWillClose}
      overshootRight={false}
      friction={2}
      rightThreshold={60}
      dragOffsetFromLeftEdge={isOpen ? DRAG_OFFSET : Number.MAX_SAFE_INTEGER}
    >
      {children}
    </Swipeable>
  );
}

SwipeActionRow.propTypes = {
  // Draws the button the row opens on.
  renderAction: PropTypes.func.isRequired,
  // Gets the row's `Swipeable`, whose `close()` shuts it.
  swipeRef: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
  children: PropTypes.node,
};
