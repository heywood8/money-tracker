import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import PropTypes from 'prop-types';
import { useUpcomingPull } from '../../hooks/useUpcomingDrawer';

/**
 * The view around the operations list that opens the drawer of upcoming
 * operations on a pull from the top (see useUpcomingPull).
 *
 * A component of its own because it keeps whether the list is at its top: that
 * changes with every trip away from the top and back, and must re-render this
 * wrapper only, not the list inside it. The list reports its offset through the
 * ref. The wrapper stays in the tree when there is nothing to pull, so the list
 * is never remounted by an operation coming or going.
 */
const UpcomingPullArea = forwardRef(({ drawer, active, onReveal, onRefresh = null, children }, ref) => {
  const [atTop, setAtTop] = useState(true);
  const reportOffset = useCallback((offset) => setAtTop(offset <= 0), []);
  useImperativeHandle(ref, () => ({ reportOffset }), [reportOffset]);

  // Gaining or losing the refresh control swaps the native view over the
  // ScrollView, so the ScrollView is mounted anew: at its top, with no scroll
  // event to say so.
  const refreshable = Boolean(onRefresh);
  useEffect(() => setAtTop(true), [refreshable]);

  const gesture = useUpcomingPull(drawer, { enabled: active && atTop, onReveal, onRefresh });

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.area} collapsable={false}>
        {children}
      </View>
    </GestureDetector>
  );
});

UpcomingPullArea.displayName = 'UpcomingPullArea';

UpcomingPullArea.propTypes = {
  drawer: PropTypes.object.isRequired,
  // There is a closed drawer to open.
  active: PropTypes.bool.isRequired,
  onReveal: PropTypes.func.isRequired,
  onRefresh: PropTypes.func,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  area: {
    flex: 1,
  },
});

export default UpcomingPullArea;
