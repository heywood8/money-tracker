import { renderHook, act } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { useAnimatedStyle, withSpring } from 'react-native-reanimated';
import useSheetSubPanel from '../../app/hooks/useSheetSubPanel';

describe('useSheetSubPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const renderPanel = (options = {}) => renderHook(
    (props) => useSheetSubPanel({ isMounted: true, onClosed: jest.fn(), ...options, ...props }),
    { initialProps: {} },
  );

  it('takes no taps from the moment it is told to close until it opens again', async () => {
    const { result } = await renderPanel();
    await act(() => result.current.open());
    expect(result.current.panelProps.isClosing).toBe(false);

    await act(() => result.current.close());
    expect(result.current.panelProps.isClosing).toBe(true);

    await act(() => result.current.open());
    expect(result.current.panelProps.isClosing).toBe(false);
  });

  it('takes no taps while a swiped panel is still leaving, and puts the keyboard away', async () => {
    const dismissKeyboard = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const onClosed = jest.fn();
    const { result } = await renderPanel({ onClosed });
    await act(() => result.current.open());
    const pan = Gesture.Pan.mock.results.at(-1).value;
    withSpring.mockImplementationOnce((value) => value);

    await act(() => {
      pan.onStart.mock.calls.at(-1)[0]({ x: 100, translationX: 0 });
      pan.onEnd.mock.calls.at(-1)[0]({ x: 900, translationX: 800, velocityX: 0 });
    });
    expect(result.current.panelProps.isClosing).toBe(true);
    expect(dismissKeyboard).toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
    dismissKeyboard.mockRestore();
  });

  it('tells the host once the panel has left', async () => {
    const onClosed = jest.fn();
    const { result } = await renderPanel({ onClosed });
    let end;
    withSpring.mockImplementationOnce((value, _config, onEnd) => { end = onEnd; return value; });

    await act(() => result.current.open());
    await act(() => result.current.close());
    expect(onClosed).not.toHaveBeenCalled();

    await act(() => end(true));
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  describe('the form underneath', () => {
    // The form's style is the hook's last animated style.
    const formOpacity = () => useAnimatedStyle.mock.calls.at(-1)[0]().opacity;

    it('is hidden only while the panel covers it whole', async () => {
      const { result } = await renderPanel();
      await act(() => result.current.open());
      expect(formOpacity()).toBe(0);

      withSpring.mockImplementationOnce((value) => value);
      await act(() => result.current.close());
      expect(formOpacity()).toBe(1);
    });

    it('is there when no panel is', async () => {
      await renderPanel({ isMounted: false });
      expect(formOpacity()).toBe(1);
    });
  });
});
