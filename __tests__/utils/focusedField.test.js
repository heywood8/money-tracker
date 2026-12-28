import { TextInput } from 'react-native';
import { isFieldInView, locateFocusedField, offsetToReveal } from '../../app/utils/focusedField';

const container = { name: 'container' };

describe('locateFocusedField', () => {
  afterEach(() => jest.restoreAllMocks());

  const focus = (field) => jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field);

  it('hands over the place of the field in the container', () => {
    const field = { measureLayout: jest.fn((_to, onDone) => onDone(16, 420, 300, 56)) };
    focus(field);
    const onFound = jest.fn();
    locateFocusedField(container, onFound);
    expect(field.measureLayout.mock.calls[0][0]).toBe(container);
    expect(onFound).toHaveBeenCalledWith({ field, y: 420, height: 56 });
  });

  it('stays quiet for a field that is somewhere else', () => {
    focus({ measureLayout: (_to, _onDone, onFail) => onFail() });
    const onFound = jest.fn();
    locateFocusedField(container, onFound);
    expect(onFound).not.toHaveBeenCalled();
  });

  it('stays quiet with no focus or no container', () => {
    const onFound = jest.fn();
    focus(null);
    locateFocusedField(container, onFound);
    const field = { measureLayout: jest.fn() };
    focus(field);
    locateFocusedField(null, onFound);
    expect(field.measureLayout).not.toHaveBeenCalled();
    expect(onFound).not.toHaveBeenCalled();
  });
});

describe('isFieldInView', () => {
  it('wants the whole field', () => {
    expect(isFieldInView({ y: 100, height: 50, offset: 100, viewport: 50 })).toBe(true);
    expect(isFieldInView({ y: 100, height: 50, offset: 101, viewport: 50 })).toBe(false);
    expect(isFieldInView({ y: 100, height: 50, offset: 90, viewport: 59 })).toBe(false);
  });
});

describe('offsetToReveal', () => {
  const margin = 20;

  it('leaves a field that is in view', () => {
    expect(offsetToReveal({ y: 100, height: 50, offset: 0, viewport: 300, margin })).toBeNull();
  });

  it('puts a field from under the bottom edge above it', () => {
    expect(offsetToReveal({ y: 500, height: 50, offset: 100, viewport: 300, margin })).toBe(270);
  });

  // Where Android leaves it when it does the scrolling itself.
  it('does not leave a field flush with the bottom edge', () => {
    expect(offsetToReveal({ y: 500, height: 50, offset: 250, viewport: 300, margin })).toBe(270);
    expect(offsetToReveal({ y: 500, height: 50, offset: 270, viewport: 300, margin })).toBeNull();
  });

  it('puts a field from over the top edge below it', () => {
    expect(offsetToReveal({ y: 500, height: 50, offset: 600, viewport: 300, margin })).toBe(480);
    expect(offsetToReveal({ y: 5, height: 50, offset: 600, viewport: 300, margin })).toBe(0);
  });

  it('shows the top of a field taller than the viewport', () => {
    expect(offsetToReveal({ y: 500, height: 400, offset: 0, viewport: 300, margin })).toBe(480);
  });
});
