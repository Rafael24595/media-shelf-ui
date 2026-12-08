// fitLinks decides how the top bar's links share its width (ADR-0025): given their widths in
// order, the room in the bar, the width of the More button and the gap between them, it says
// how many links stay in the bar. All of them when they fit; otherwise as many as fit beside
// More, the rest going to its menu (none stay when not even the first one fits).
export function fitLinks(widths: readonly number[], available: number, more: number, gap: number): number {
  const width = (n: number): number => widths.slice(0, n).reduce((sum, w) => sum + w, 0) + Math.max(0, n - 1) * gap;
  if (width(widths.length) <= available) return widths.length;
  let n = widths.length - 1;
  while (n > 0 && width(n) + gap + more > available) n--;
  return n;
}
