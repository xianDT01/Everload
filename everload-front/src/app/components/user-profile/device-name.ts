/** What a browser or the app says of itself, in short. */
export interface Device { phone: boolean; app: boolean; browser: string; system: string }

const first = (text: string, names: [RegExp, string][]): string => names.find(([mark]) => mark.test(text))?.[1] ?? '';

export function readDevice(agent: string | null | undefined): Device {
  const text = agent || '';
  if (/^okhttp|^dalvik|everload/i.test(text)) return { phone: true, app: true, browser: '', system: 'Android' };
  // The order matters: almost all of them also say Chrome or Safari, and Android also says Linux.
  return {
    phone: /Mobi|Android|iPhone|iPad/i.test(text), app: false,
    browser: first(text, [[/Edg/, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]),
    system: first(text, [[/Windows/, 'Windows'], [/Android/, 'Android'], [/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Mac OS X|Macintosh/, 'macOS'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']])
  };
}
