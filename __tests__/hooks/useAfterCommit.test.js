import React, { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { fireEvent, render, renderHook, act } from '@testing-library/react-native';
import useAfterCommit from '../../app/hooks/useAfterCommit';

describe('useAfterCommit', () => {
  it('runs once what was set in the same handler is mounted, on every call', async () => {
    const seen = [];
    let isMounted = false;
    // eslint-disable-next-line react/prop-types
    const Content = ({ id }) => {
      React.useLayoutEffect(() => {
        isMounted = true;
        return () => { isMounted = false; };
      }, []);
      return <Text>{id}</Text>;
    };
    const Host = () => {
      const [shown, setShown] = useState(null);
      const slideIn = useAfterCommit(() => seen.push([shown, isMounted]));
      const open = (id) => {
        setShown(id);
        slideIn();
        seen.push('handler done');
      };
      return (
        <Pressable testID="open" onPress={() => open(shown === 'a' ? 'b' : 'a')}>
          {shown && <Content id={shown} />}
        </Pressable>
      );
    };
    const { getByTestId } = await render(<Host />);
    expect(seen).toEqual([]);
    await fireEvent.press(getByTestId('open'));
    await fireEvent.press(getByTestId('open'));
    expect(seen).toEqual(['handler done', ['a', true], 'handler done', ['b', true]]);
  });

  it('hands out one function for good', async () => {
    const { result, rerender } = await renderHook(() => useAfterCommit(() => {}));
    const first = result.current;
    await rerender({});
    await act(async () => { first(); });
    expect(result.current).toBe(first);
  });
});
