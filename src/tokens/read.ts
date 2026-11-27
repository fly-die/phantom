/** Reads a design token from the page, for code that paints on a canvas. */
export function readToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** A token colour as 0-255 red, green and blue. Accepts #rgb and #rrggbb. */
export function readRgb(name: string): [number, number, number] {
  return parseHex(readToken(name));
}

export function parseHex(value: string): [number, number, number] {
  let hex = value.replace('#', '').trim();
  if (hex.length === 3) hex = [...hex].map((digit) => digit + digit).join('');
  const number = Number.parseInt(hex.slice(0, 6), 16);
  if (hex.length < 6 || Number.isNaN(number)) return [0, 0, 0];
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}
