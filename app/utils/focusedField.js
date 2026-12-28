import { TextInput } from 'react-native';

const ignore = () => {};

/**
 * Finds the text field that holds the focus inside `container` (a host view) and
 * hands `onFound` where it is, in the container's own coordinates. Nothing is called
 * when no field has the focus, or when the one that has it is somewhere else.
 */
export const locateFocusedField = (container, onFound) => {
  const field = TextInput.State?.currentlyFocusedInput?.();
  if (!field?.measureLayout || !container) return;
  field.measureLayout(
    container,
    (_x, y, _width, height) => onFound({ field, y, height }),
    ignore,
  );
};

/** Whether all of the field can be seen in a viewport scrolled to `offset`. */
export const isFieldInView = ({ y, height, offset, viewport }) => (
  y >= offset && y + height <= offset + viewport
);

/**
 * Where to scroll so that the field is in view with `margin` to spare under it, or null
 * if it is already. A field taller than the viewport shows its top.
 */
export const offsetToReveal = ({ y, height, offset, viewport, margin }) => {
  if (isFieldInView({ y, height: height + margin, offset, viewport })) return null;
  const top = Math.max(0, y - margin);
  if (y < offset) return top;
  return Math.min(top, y + height + margin - viewport);
};
