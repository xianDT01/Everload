export interface CustomTheme {
  id: string;
  label: string;
  background: string;
  text: string;
  accent: string;
  second: string;
}
export const THEME_COLOURS = ['background', 'text', 'accent', 'second'] as const;
export type ThemeColour = typeof THEME_COLOURS[number];
export const MAX_CUSTOM_THEMES = 12;

const HEX = /^#[0-9a-f]{6}$/i;

/** Only what is safe to write into a stylesheet: a generated id and four plain colours. */
export function readCustomThemes(raw: unknown): CustomTheme[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.filter((theme): theme is CustomTheme => {
    const ok = !!theme && /^custom-[a-z0-9]{1,12}$/.test(theme.id) && !seen.has(theme.id) && typeof theme.label === 'string'
      && THEME_COLOURS.every(colour => HEX.test(theme[colour]));
    if (ok) seen.add(theme.id);
    return ok;
  }).slice(0, MAX_CUSTOM_THEMES)
    .map(({ id, label, background, text, accent, second }) => ({ id, label: label.slice(0, 30), background, text, accent, second }));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export const isDark = (theme: CustomTheme) => luminance(theme.background) < 0.18;

/** The same variables as the built-in themes, mixed from the four chosen colours. */
export function themeCss(theme: CustomTheme): string {
  const { background, text, accent, second } = theme;
  const mix = (colour: string, percent: number, other: string) => `color-mix(in srgb, ${colour} ${percent}%, ${other})`;
  const dark = isDark(theme);
  return `.theme-${theme.id}{--color-black:${background};--color-white:${text};`
    + `--color-slate-400:${mix(text, 72, background)};--color-slate-500:${mix(text, 54, background)};--color-neutral-900:${mix(text, 9, background)};`
    + `--color-indigo-400:${accent};--color-indigo-500:${accent};--color-indigo-600:${mix(accent, 80, second)};--color-indigo-900:${mix(accent, 18, background)};`
    + `--color-purple-600:${second};--color-purple-700:${mix(second, 80, background)};`
    + `--color-green-500:${dark ? '#5fd28b' : '#23803f'};--color-red-400:${dark ? '#ff7b86' : '#c02c3c'};`
    + `--ml-ambient-start:${mix(accent, 55, background)};--ml-ambient-middle:${mix(second, 38, background)};--ml-ambient-end:${mix(accent, 14, background)};}`;
}

/** `rgb(1, 2, 3)` as browsers report it, to `#010203`; null for anything else. */
export function toHex(colour: string): string | null {
  const parts = colour.match(/^rgba?\((\d+), (\d+), (\d+)/);
  return parts ? '#' + parts.slice(1, 4).map(part => (+part).toString(16).padStart(2, '0')).join('') : null;
}
