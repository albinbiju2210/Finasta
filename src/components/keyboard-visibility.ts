// All coordinates are in window points. Account for both resize and overlay.
export function keyboardVisibility(top: number, height: number, keyboardTop: number,
  fieldTop: number, fieldHeight: number, offset: number) {
  const bottom = Math.min(top + height, keyboardTop);
  const overlap = Math.max(0, top + height - bottom);
  const space = Math.max(0, bottom - top - fieldHeight);
  const margin = Math.min(fieldHeight / 2, space / 2);
  const delta = fieldTop < top ? fieldTop - top - margin
    : fieldTop + fieldHeight + margin > bottom ? fieldTop - top - space / 2 : 0;
  return { overlap, y: Math.max(0, offset + delta) };
}
