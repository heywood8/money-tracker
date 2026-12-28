import React, { createRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Keyboard, Text, TextInput } from 'react-native';
import FormScrollView from '../../app/components/FormScrollView';

const CONTENT = { name: 'content' };
const MARGIN = 20;

let showKeyboard;
let scrollRef;
let field;

const fieldAt = (y, height = 50) => ({
  y,
  height,
  measureLayout(_container, onDone) { onDone(0, this.y, 300, this.height); },
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
  jest.spyOn(Keyboard, 'addListener').mockImplementation((event, handler) => {
    if (event === 'keyboardDidShow') showKeyboard = handler;
    return { remove: jest.fn() };
  });
  field = fieldAt(500);
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockImplementation(() => field);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const setup = async (props = {}) => {
  scrollRef = createRef();
  const screen = await render(
    <FormScrollView ref={scrollRef} testID="form" {...props}><Text>Form</Text></FormScrollView>,
  );
  const form = screen.getByTestId('form');
  scrollRef.current.getInnerViewRef = () => CONTENT;
  scrollRef.current.scrollTo = jest.fn();
  const at = (y) => ({ nativeEvent: { contentOffset: { y } } });
  return {
    layout: (height) => fireEvent(form, 'layout', { nativeEvent: { layout: { height } } }),
    grow: () => fireEvent(form, 'contentSizeChange', 300, 900),
    scroll: (y) => fireEvent(form, 'scroll', at(y)),
    drag: async (from, to) => {
      await fireEvent(form, 'scrollBeginDrag', at(from));
      await fireEvent(form, 'scroll', at(to));
      await fireEvent(form, 'scrollEndDrag', at(to));
    },
    rest: (y) => fireEvent(form, 'momentumScrollEnd', at(y)),
    settle: () => act(async () => { jest.runAllTimers(); }),
    unmount: screen.unmount,
  };
};

const scrolls = () => scrollRef.current.scrollTo.mock.calls.map(([options]) => options.y);

describe('FormScrollView', () => {
  it('brings the field into view once the keyboard has taken its room', async () => {
    const { layout, settle } = await setup();
    await layout(700);
    await layout(500);
    await layout(300);
    expect(scrolls()).toEqual([]);
    await settle();
    expect(scrolls()).toEqual([500 + 50 + MARGIN - 300]);
  });

  it('counts from where the form is scrolled to', async () => {
    const { layout, scroll, settle } = await setup();
    await layout(700);
    await scroll(280);
    await layout(300);
    await settle();
    expect(scrolls()).toEqual([]);
  });

  it('follows a field pushed down by what has grown above it', async () => {
    const { layout, scroll, grow, settle } = await setup();
    await layout(300);
    await scroll(270);
    field.y = 560;
    await grow();
    await settle();
    expect(scrolls()).toEqual([560 + 50 + MARGIN - 300]);
  });

  it('does not scroll when the form gets its room back', async () => {
    const { layout, settle } = await setup();
    await layout(300);
    await layout(400);
    await settle();
    expect(scrolls()).toEqual([]);
  });

  it('does not scroll without a keyboard', async () => {
    Keyboard.isVisible.mockReturnValue(false);
    const { layout, grow, settle } = await setup();
    await layout(700);
    await layout(300);
    await grow();
    await settle();
    expect(scrolls()).toEqual([]);
  });

  it('does not scroll for a keyboard put away before the form has settled', async () => {
    const { layout, settle } = await setup();
    await layout(700);
    await layout(300);
    Keyboard.isVisible.mockReturnValue(false);
    await settle();
    expect(scrolls()).toEqual([]);
  });

  describe('a field the user has scrolled away from', () => {
    const leave = async () => {
      const form = await setup();
      await form.layout(300);
      await form.scroll(270);
      await form.drag(270, 0);
      return form;
    };

    it('is left alone', async () => {
      const { grow, settle } = await leave();
      await grow();
      await settle();
      expect(scrolls()).toEqual([]);
    });

    // Still in view when the finger lifts, gone by the time the form comes to rest.
    it('is left alone when a fling took it away', async () => {
      const { layout, scroll, drag, rest, grow, settle } = await setup();
      await layout(300);
      await scroll(270);
      await drag(270, 260);
      await scroll(0);
      await rest(0);
      await grow();
      await settle();
      expect(scrolls()).toEqual([]);
    });

    it('is followed again once it is scrolled back to', async () => {
      const { drag, grow, settle } = await leave();
      await drag(0, 270);
      field.y = 560;
      await grow();
      await settle();
      expect(scrolls()).toHaveLength(1);
    });

    it('is followed again when the keyboard comes back for it', async () => {
      const { grow, settle } = await leave();
      await act(async () => { showKeyboard(); });
      await grow();
      await settle();
      expect(scrolls()).toHaveLength(1);
    });

    it('does not count for another field', async () => {
      const { grow, settle } = await leave();
      field = fieldAt(600);
      await grow();
      await settle();
      expect(scrolls()).toHaveLength(1);
    });
  });

  it('still tells the host about its size', async () => {
    const onLayout = jest.fn();
    const onContentSizeChange = jest.fn();
    const { layout, grow } = await setup({ onLayout, onContentSizeChange });
    await layout(300);
    await grow();
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(onContentSizeChange).toHaveBeenCalledWith(300, 900);
  });

  it('drops a pending scroll when it goes', async () => {
    const { layout, unmount } = await setup();
    await layout(700);
    await layout(300);
    const { scrollTo } = scrollRef.current;
    await unmount();
    jest.runAllTimers();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
