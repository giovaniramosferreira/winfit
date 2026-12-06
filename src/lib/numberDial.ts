/**
 * Keep typed hundredths; gesture precision is finer than the displayed tenth.
 * With `step` (e.g. 0.25 kg) the value snaps to that grid, so 17.5 and 18.75 survive intact.
 */
export function dialValue(value: number, min: number, integer = false, max = Infinity, step?: number): number | null {
  if (!Number.isFinite(value)) return null
  const snapped = integer ? Math.round(value)
    : step && step > 0 ? Math.round(Math.round(value / step) * step * 100) / 100
    : Math.round(value * 100) / 100
  return Math.min(max, Math.max(min, snapped))
}

/** Slow movement is precise; acceleration is continuous and bounded. */
export function dialMotion(pixels: number, elapsedMs: number, integer: boolean): number {
  const speed = Math.abs(pixels) / Math.max(elapsedMs, 1)
  const gain = 1 + Math.min(9, Math.max(0, speed - 0.25) * 4)
  return pixels * gain / (integer ? 12 : 80)
}
