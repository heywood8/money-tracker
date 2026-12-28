import { act, renderHook } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { withTiming } from 'react-native-reanimated';
import PennyKeyboard from '../../modules/penny-keyboard';
import useKeyboardHeight from '../../app/hooks/useKeyboardHeight';

jest.mock('../../modules/penny-keyboard', () => ({
  __esModule: true,
  default: { addListener: jest.fn() },
}));

let listeners;
const emit = (event, payload) => act(async () => { listeners.get(event)(payload); });
const show = (height) => emit('keyboardDidShow', { endCoordinates: { height } });

beforeEach(() => {
  listeners = new Map();
  const addListener = (event, handler) => {
    listeners.set(event, handler);
    return { remove: () => listeners.delete(event) };
  };
  jest.spyOn(Keyboard, 'addListener').mockImplementation(addListener);
  jest.spyOn(Keyboard, 'metrics').mockReturnValue(undefined);
  PennyKeyboard.addListener.mockImplementation(addListener);
  withTiming.mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe('useKeyboardHeight', () => {
  it('follows the keyboard up, through a change of height, and down', async () => {
    const { result } = await renderHook(() => useKeyboardHeight());
    expect(result.current.value).toBe(0);
    await show(312);
    expect(result.current.value).toBe(312);
    await emit('onHeightChange', { height: 350 });
    expect(result.current.value).toBe(350);
    await emit('keyboardDidHide', {});
    expect(result.current.value).toBe(0);
  });

  it('starts from a keyboard that is already up', async () => {
    Keyboard.metrics.mockReturnValue({ height: 312 });
    const { result } = await renderHook(() => useKeyboardHeight());
    expect(result.current.value).toBe(312);
  });

  it('does not listen while disabled', async () => {
    await renderHook(() => useKeyboardHeight({ enabled: false }));
    expect(listeners.size).toBe(0);
  });

  it('takes no notice of a keyboard that is not its concern', async () => {
    Keyboard.metrics.mockReturnValue({ height: 312 });
    const { result } = await renderHook(() => useKeyboardHeight({ when: () => {} }));
    await show(312);
    await emit('onHeightChange', { height: 350 });
    await emit('keyboardDidHide', {});
    expect(result.current.value).toBe(0);
    expect(withTiming).not.toHaveBeenCalled();
  });

  it('asks again for every keyboard', async () => {
    let isMine = false;
    const when = (follow) => { if (isMine) follow(); };
    const { result } = await renderHook(() => useKeyboardHeight({ when }));
    await show(312);
    expect(result.current.value).toBe(0);
    isMine = true;
    await show(312);
    expect(result.current.value).toBe(312);
  });
});
