export interface FeishuEventPalette {
  /** Vivid upcoming / in-progress states */
  bg: string;
  hoverBg: string;
  bar: string;
  title: string;
  time: string;
  dot: string;
  /** Faded past states (1:1 Feishu ended event appearance) */
  pastBg: string;
  pastHoverBg: string;
  pastBar: string;
  pastTitle: string;
  pastTime: string;
  pastDot: string;
  /** Unresponded (needs_action) border/text */
  border: string;
}

/** Exact Feishu Primary Blue palette extracted from native Windows desktop screenshots */
export const FEISHU_BLUE: FeishuEventPalette = {
  bg: "#E1EAFF",
  hoverBg: "#D4E2FE",
  bar: "#3370FF",
  title: "#1456F0",
  time: "#245BDB",
  dot: "#3370FF",
  pastBg: "#F0F4FF",
  pastHoverBg: "#E6EEFE",
  pastBar: "#9BB9FF",
  pastTitle: "#7A9BE8",
  pastTime: "#8BA8EC",
  pastDot: "#9BB9FF",
  border: "#3370FF",
};

const FEISHU_ORANGE: FeishuEventPalette = {
  bg: "#FFF1E0",
  hoverBg: "#FFE6C7",
  bar: "#FF8800",
  title: "#B85C00",
  time: "#D46B08",
  dot: "#FF8800",
  pastBg: "#FFF8F0",
  pastHoverBg: "#FFF1E0",
  pastBar: "#FFC380",
  pastTitle: "#D19D66",
  pastTime: "#D9AD7D",
  pastDot: "#FFC380",
  border: "#FF8800",
};

const FEISHU_GREEN: FeishuEventPalette = {
  bg: "#E3F6EC",
  hoverBg: "#D2F0E0",
  bar: "#2EA121",
  title: "#1E6F16",
  time: "#26841C",
  dot: "#2EA121",
  pastBg: "#F2FBF6",
  pastHoverBg: "#E6F6ED",
  pastBar: "#8ED486",
  pastTitle: "#78B372",
  pastTime: "#8AC085",
  pastDot: "#8ED486",
  border: "#2EA121",
};

const FEISHU_PURPLE: FeishuEventPalette = {
  bg: "#EFE9FF",
  hoverBg: "#E3D9FF",
  bar: "#7F3BF5",
  title: "#5721B8",
  time: "#6A2CD9",
  dot: "#7F3BF5",
  pastBg: "#F7F4FF",
  pastHoverBg: "#EFE9FF",
  pastBar: "#BDA0FA",
  pastTitle: "#9C7FD9",
  pastTime: "#AC93E0",
  pastDot: "#BDA0FA",
  border: "#7F3BF5",
};

const FEISHU_RED: FeishuEventPalette = {
  bg: "#FDECEB",
  hoverBg: "#FBDCD9",
  bar: "#F54A45",
  title: "#C22723",
  time: "#D83931",
  dot: "#F54A45",
  pastBg: "#FEF5F4",
  pastHoverBg: "#FDECEB",
  pastBar: "#FAA4A1",
  pastTitle: "#DB8B88",
  pastTime: "#E29D9A",
  pastDot: "#FAA4A1",
  border: "#F54A45",
};

const FEISHU_TEAL: FeishuEventPalette = {
  bg: "#E0F5F4",
  hoverBg: "#CEEFEB",
  bar: "#04B49C",
  title: "#037A69",
  time: "#049682",
  dot: "#04B49C",
  pastBg: "#F0FAF9",
  pastHoverBg: "#E3F6F4",
  pastBar: "#7CD8CB",
  pastTitle: "#6DB8AD",
  pastTime: "#80C4BA",
  pastDot: "#7CD8CB",
  border: "#04B49C",
};

/**
 * Convert Feishu signed 32-bit ARGB integer to RGB tuple.
 * Examples: -11034625 -> Blue, -30720 -> Orange (#FF8800).
 */
export function feishuIntToRgb(colorInt: number): [number, number, number] | null {
  if (!Number.isFinite(colorInt) || colorInt === -1 || colorInt === 0) {
    return null;
  }
  const u = colorInt >>> 0;
  const r = (u >> 16) & 0xff;
  const g = (u >> 8) & 0xff;
  const b = u & 0xff;
  return [r, g, b];
}

export function feishuIntToHex(colorInt: number): string {
  const rgb = feishuIntToRgb(colorInt);
  if (!rgb) return "#3370FF";
  const palette = getPaletteForFeishuColor(colorInt);
  return palette.bar;
}

function rgbToHue(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  if (d === 0) return 220;
  let h = 0;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h = Math.round(h * 60);
  return h < 0 ? h + 360 : h;
}

export function getPaletteForFeishuColor(colorInt: number): FeishuEventPalette {
  const rgb = feishuIntToRgb(colorInt);
  if (!rgb) return FEISHU_BLUE;
  const [r, g, b] = rgb;
  const hue = rgbToHue(r, g, b);

  if (hue >= 195 && hue <= 255) return FEISHU_BLUE;
  if (hue > 255 && hue <= 325) return FEISHU_PURPLE;
  if (hue > 325 || hue < 15) return FEISHU_RED;
  if (hue >= 15 && hue < 65) return FEISHU_ORANGE;
  if (hue >= 65 && hue < 155) return FEISHU_GREEN;
  return FEISHU_TEAL;
}
