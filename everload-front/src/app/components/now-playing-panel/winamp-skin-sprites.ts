/** [sheet, x, y, width, height] of each piece, as laid out by the classic Winamp 2 skin format. */
export type Sprite = readonly [sheet: string, x: number, y: number, width: number, height: number, label?: string];
export const SHEET_SIZES: Record<string, [number, number]> = {
  MAIN: [275, 116], TITLEBAR: [344, 87], CBUTTONS: [136, 36], NUMBERS: [108, 13], PLAYPAUS: [42, 9], MONOSTER: [56, 24], VOLUME: [68, 433],
  BALANCE: [68, 433], POSBAR: [307, 10], SHUFREP: [92, 85], TEXT: [155, 18], EQMAIN: [275, 315], PLEDIT: [280, 186]
};
export const SPRITES = {
  main: ['MAIN', 0, 0, 275, 116], title: ['TITLEBAR', 27, 0, 275, 14, 'EVERLOAD'], titleOff: ['TITLEBAR', 27, 15, 275, 14, 'EVERLOAD'],
  shade: ['TITLEBAR', 27, 29, 275, 14], shadeOff: ['TITLEBAR', 27, 42, 275, 14], clutter: ['TITLEBAR', 304, 0, 8, 43],
  options: ['TITLEBAR', 0, 0, 9, 9], optionsDown: ['TITLEBAR', 0, 9, 9, 9], minimize: ['TITLEBAR', 9, 0, 9, 9, '_'], minimizeDown: ['TITLEBAR', 9, 9, 9, 9, '_'],
  close: ['TITLEBAR', 18, 0, 9, 9, 'x'], closeDown: ['TITLEBAR', 18, 9, 9, 9, 'x'], roll: ['TITLEBAR', 0, 18, 9, 9, '-'], rollDown: ['TITLEBAR', 9, 18, 9, 9, '-'],
  unroll: ['TITLEBAR', 0, 27, 9, 9, '+'], unrollDown: ['TITLEBAR', 9, 27, 9, 9, '+'],
  previous: ['CBUTTONS', 0, 0, 23, 18, '|<'], previousDown: ['CBUTTONS', 0, 18, 23, 18, '|<'], play: ['CBUTTONS', 23, 0, 23, 18, '>'], playDown: ['CBUTTONS', 23, 18, 23, 18, '>'],
  pause: ['CBUTTONS', 46, 0, 23, 18, '||'], pauseDown: ['CBUTTONS', 46, 18, 23, 18, '||'], stop: ['CBUTTONS', 69, 0, 23, 18, '[]'], stopDown: ['CBUTTONS', 69, 18, 23, 18, '[]'],
  next: ['CBUTTONS', 92, 0, 22, 18, '>|'], nextDown: ['CBUTTONS', 92, 18, 22, 18, '>|'], eject: ['CBUTTONS', 114, 0, 22, 16, '^'], ejectDown: ['CBUTTONS', 114, 16, 22, 16, '^'],
  playing: ['PLAYPAUS', 0, 0, 9, 9], paused: ['PLAYPAUS', 9, 0, 9, 9], stopped: ['PLAYPAUS', 18, 0, 9, 9],
  stereo: ['MONOSTER', 0, 0, 29, 12, 'stereo'], stereoOff: ['MONOSTER', 0, 12, 29, 12, 'stereo'], monoOff: ['MONOSTER', 29, 12, 27, 12, 'mono'],
  volumeThumb: ['VOLUME', 15, 422, 14, 11], volumeThumbDown: ['VOLUME', 0, 422, 14, 11], balanceThumb: ['BALANCE', 15, 422, 14, 11], balanceThumbDown: ['BALANCE', 0, 422, 14, 11],
  position: ['POSBAR', 0, 0, 248, 10], positionThumb: ['POSBAR', 248, 0, 29, 10], positionThumbDown: ['POSBAR', 278, 0, 29, 10],
  shuffle: ['SHUFREP', 28, 0, 47, 15, 'SHUFFLE'], shuffleDown: ['SHUFREP', 28, 15, 47, 15, 'SHUFFLE'], shuffleOn: ['SHUFREP', 28, 30, 47, 15, 'SHUFFLE'], shuffleOnDown: ['SHUFREP', 28, 45, 47, 15, 'SHUFFLE'],
  repeat: ['SHUFREP', 0, 0, 28, 15, 'REP'], repeatDown: ['SHUFREP', 0, 15, 28, 15, 'REP'], repeatOn: ['SHUFREP', 0, 30, 28, 15, 'REP'], repeatOnDown: ['SHUFREP', 0, 45, 28, 15, 'REP'],
  eq: ['SHUFREP', 0, 61, 23, 12, 'EQ'], eqDown: ['SHUFREP', 46, 61, 23, 12, 'EQ'], eqOn: ['SHUFREP', 0, 73, 23, 12, 'EQ'], eqOnDown: ['SHUFREP', 46, 73, 23, 12, 'EQ'],
  playlist: ['SHUFREP', 23, 61, 23, 12, 'PL'], playlistDown: ['SHUFREP', 69, 61, 23, 12, 'PL'], playlistOn: ['SHUFREP', 23, 73, 23, 12, 'PL'], playlistOnDown: ['SHUFREP', 69, 73, 23, 12, 'PL'],
  eqMain: ['EQMAIN', 0, 0, 275, 116], eqTitle: ['EQMAIN', 0, 134, 275, 14, 'EQUALIZER'], eqTitleOff: ['EQMAIN', 0, 149, 275, 14, 'EQUALIZER'], eqClose: ['EQMAIN', 0, 116, 9, 9, 'x'], eqCloseDown: ['EQMAIN', 0, 125, 9, 9, 'x'],
  eqPower: ['EQMAIN', 10, 119, 26, 12, 'ON'], eqPowerDown: ['EQMAIN', 128, 119, 26, 12, 'ON'], eqPowerOn: ['EQMAIN', 69, 119, 26, 12, 'ON'], eqPowerOnDown: ['EQMAIN', 187, 119, 26, 12, 'ON'],
  eqAuto: ['EQMAIN', 36, 119, 32, 12, 'AUTO'], eqAutoDown: ['EQMAIN', 154, 119, 32, 12, 'AUTO'], eqAutoOn: ['EQMAIN', 95, 119, 32, 12, 'AUTO'], eqAutoOnDown: ['EQMAIN', 213, 119, 32, 12, 'AUTO'],
  eqPresets: ['EQMAIN', 224, 164, 44, 12, 'PRESETS'], eqPresetsDown: ['EQMAIN', 224, 176, 44, 12, 'PRESETS'], eqThumb: ['EQMAIN', 0, 164, 11, 11], eqThumbDown: ['EQMAIN', 0, 176, 11, 11], eqGraph: ['EQMAIN', 0, 294, 113, 19],
  plCorner: ['PLEDIT', 0, 0, 25, 20], plTitle: ['PLEDIT', 26, 0, 100, 20, 'PLAYLIST'], plTop: ['PLEDIT', 127, 0, 25, 20], plRight: ['PLEDIT', 153, 0, 25, 20, 'x'],
  plCornerOff: ['PLEDIT', 0, 21, 25, 20], plTitleOff: ['PLEDIT', 26, 21, 100, 20, 'PLAYLIST'], plTopOff: ['PLEDIT', 127, 21, 25, 20], plRightOff: ['PLEDIT', 153, 21, 25, 20, 'x'],
  plSideLeft: ['PLEDIT', 0, 42, 12, 29], plSideRight: ['PLEDIT', 31, 42, 20, 29], plBottomLeft: ['PLEDIT', 0, 72, 125, 38, 'ADD REM SEL MISC'], plBottomRight: ['PLEDIT', 126, 72, 150, 38],
  plHandle: ['PLEDIT', 52, 53, 8, 18], plHandleDown: ['PLEDIT', 61, 53, 8, 18]
} as const satisfies Record<string, Sprite>;
export type SpriteName = keyof typeof SPRITES;

/** Backgrounds of the sliders: 28 pictures, from empty to full. */
export const volumeFrame = (sheet: 'VOLUME' | 'BALANCE', level: number): Sprite => [sheet, sheet === 'VOLUME' ? 0 : 9, Math.round(clamp(level) * 27) * 15, sheet === 'VOLUME' ? 68 : 38, 13];
export const eqFrame = (level: number): Sprite => { const frame = Math.round(clamp(level) * 27); return ['EQMAIN', 13 + frame % 14 * 15, frame < 14 ? 164 : 229, 14, 63]; };
const clamp = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

const FONT = ['abcdefghijklmnopqrstuvwxyz"@   ', '0123456789….:()-\'!_+\\/[]^&%,=$#', 'åöä?* '];
/** Column and row of a character in TEXT.BMP. Accents the format lacks lose their mark. */
export function glyph(char: string): [column: number, row: number] {
  const find = (value: string): [number, number] | null => {
    const row = FONT.findIndex(line => line.includes(value));
    return row < 0 ? null : [FONT[row].indexOf(value), row];
  };
  const lower = char.toLowerCase();
  if (lower === ' ') return [30, 0];
  return find(lower) ?? find(lower.normalize('NFD')[0]) ?? find(({'<': '[', '{': '[', '>': ']', '}': ']', '’': "'", '–': '-', '—': '-'} as Record<string, string>)[lower] ?? '?')!;
}
export const FONT_ROWS = FONT;
