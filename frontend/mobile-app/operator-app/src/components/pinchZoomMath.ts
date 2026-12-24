/** The sums behind PinchZoom, on the UI thread. Offsets and finger positions are from the photo's middle. */
export const MAX_ZOOM = 5;
export const DOUBLE_TAP_ZOOM = 2.5;

export function clampScale(s: number): number {
  'worklet';
  return Math.min(MAX_ZOOM, Math.max(1, s));
}

/** The photo's edge never comes inside its frame. */
export function clampOffset(offset: number, size: number, scale: number): number {
  'worklet';
  const max = (size * (scale - 1)) / 2;
  return Math.min(max, Math.max(-max, offset));
}

/** The offset that keeps the point first under the fingers (`start`) under them now (`now`), `by` times bigger. */
export function zoomAround(offset: number, start: number, now: number, by: number): number {
  'worklet';
  return now - (start - offset) * by;
}
