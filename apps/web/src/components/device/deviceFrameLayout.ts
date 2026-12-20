/**
 * The largest screen of `aspect` that fits, with `reach` of its short side left free all around
 * for the device's body.
 */
export function fitDeviceFrame(aspect: number, width: number, height: number, reach: number) {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const wide = Math.max(1, aspect);
  const tall = Math.max(1, 1 / aspect);
  const shortSide = Math.min(width / (wide + 2 * reach), height / (tall + 2 * reach));
  return { width: shortSide * wide, height: shortSide * tall };
}
