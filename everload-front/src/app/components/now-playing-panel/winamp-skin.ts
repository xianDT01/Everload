import { inflate, zipEntries } from '../../services/zip';
import { FONT_ROWS, SHEET_SIZES, Sprite, SPRITES } from './winamp-skin-sprites';

export interface WinampSkin {
  name: string;
  /** Object URLs of the pictures, for CSS. */
  urls: Record<string, string>;
  pictures: Record<string, HTMLCanvasElement>;
  visualizer: string[];
  playlist: {normal: string; current: string; normalbg: string; selectedbg: string; font: string};
  /** Shape of the main and equalizer windows, for skins that are not a rectangle. */
  shapes: {main?: string; equalizer?: string};
  dispose(): void;
}
const MAX_FILE = 10485760;
const VISUALIZER = ['0,0,0', '24,33,41', '239,49,16', '206,41,16', '214,90,0', '214,102,0', '214,115,0', '198,123,8', '222,165,24', '214,181,33', '189,222,41', '148,222,33',
  '41,206,16', '50,190,16', '57,181,16', '49,156,8', '41,148,0', '24,132,8', '255,255,255', '214,214,222', '181,189,189', '160,170,175', '148,156,165', '150,150,150'].map(value => `rgb(${value})`);

export async function readWinampSkin(data: ArrayBuffer, name: string): Promise<WinampSkin> {
  if (data.byteLength > MAX_FILE) throw new Error('SKIN_SIZE');
  const bytes = new Uint8Array(data);
  const files = new Map(zipEntries(bytes, 'SKIN_FORMAT').map(entry => [entry.name.split(/[\\/]/).pop()!.toUpperCase(), entry]));
  const read = async (file: string) => { const entry = files.get(file); return entry ? inflate(bytes, entry, 'SKIN_FORMAT', MAX_FILE) : null; };
  const text = async (file: string) => (await (await read(file))?.text().catch(() => '')) ?? '';

  const pictures: Record<string, HTMLCanvasElement> = {};
  await Promise.all([...Object.keys(SHEET_SIZES), 'NUMS_EX'].map(async sheet => {
    const file = await read(sheet + '.BMP');
    const picture = file && await decode(file).catch(() => null);
    if (picture) pictures[sheet] = picture;
  }));
  if (!pictures['MAIN']) throw new Error('SKIN_FORMAT');
  pictures['NUMBERS'] ??= pictures['NUMS_EX'];
  delete pictures['NUMS_EX'];
  pictures['BALANCE'] ??= pictures['VOLUME'];
  for (const sheet of Object.keys(SHEET_SIZES)) pictures[sheet] ??= drawSheet(sheet, pictures['MAIN']);

  const urls: Record<string, string> = {};
  await Promise.all(Object.entries(pictures).map(async ([sheet, picture]) => {
    urls[sheet] = URL.createObjectURL(await new Promise<Blob>((resolve, reject) => picture.toBlob(blob => blob ? resolve(blob) : reject(new Error('SKIN_FORMAT')))));
  }));
  const [colors, playlist, region] = await Promise.all([text('VISCOLOR.TXT'), text('PLEDIT.TXT'), text('REGION.TXT')]);
  return {name, urls, pictures, visualizer: readVisualizerColors(colors), playlist: readPlaylistStyle(playlist), shapes: readShapes(region),
    dispose: () => Object.values(urls).forEach(url => URL.revokeObjectURL(url))};
}

export function readVisualizerColors(text: string): string[] {
  const lines = text.split(/\r?\n/).map(line => /^\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(line)).filter((match): match is RegExpExecArray => !!match);
  return VISUALIZER.map((fallback, index) => lines[index] ? `rgb(${lines[index].slice(1, 4).map(value => Math.min(255, +value)).join(',')})` : fallback);
}

export function readPlaylistStyle(text: string): WinampSkin['playlist'] {
  const style = {normal: '#00ff00', current: '#ffffff', normalbg: '#000000', selectedbg: '#0000c6', font: 'Arial'};
  for (const line of text.split(/\r?\n/)) {
    const [, key, value] = /^\s*(\w+)\s*=\s*(.+?)\s*$/.exec(line) ?? [];
    const id = key?.toLowerCase() as keyof typeof style;
    if (!Object.prototype.hasOwnProperty.call(style, id || '')) continue;
    if (id === 'font') style.font = value.replace(/[^\w -]/g, '').slice(0, 40) || 'Arial';
    else if (/^#?[0-9a-f]{6}/i.test(value)) style[id] = '#' + value.replace('#', '').slice(0, 6);
  }
  return style;
}

export function readShapes(text: string): WinampSkin['shapes'] {
  const shapes: WinampSkin['shapes'] = {};
  for (const section of text.split(/^\s*\[/m).slice(1)) {
    const name = section.slice(0, section.indexOf(']')).trim().toLowerCase();
    const list = (key: string) => (new RegExp('^\\s*' + key + '\\s*=\\s*([\\d\\s,.\\-]+)', 'im').exec(section)?.[1].match(/-?\d+/g) ?? []).map(Number);
    const counts = list('NumPoints'), points = list('PointList');
    if (name !== 'normal' && name !== 'equalizer' || !counts.length || points.length < 6 || points.length > 8000) continue;
    let at = 0;
    const path = counts.map(count => {
      const own = points.slice(at, at + count * 2);
      at += count * 2;
      return own.length >= 6 ? 'M' + Array.from({length: own.length >> 1}, (_, i) => own[i * 2] + ' ' + own[i * 2 + 1]).join('L') + 'Z' : '';
    }).join('');
    if (path) shapes[name === 'normal' ? 'main' : 'equalizer'] = `path('${path}')`;
  }
  return shapes;
}

async function decode(file: Blob): Promise<HTMLCanvasElement> {
  const image = await createImageBitmap(new Blob([file], {type: 'image/bmp'}));
  try {
    if (image.width > 2048 || image.height > 2048) throw new Error('SKIN_FORMAT');
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    canvas.getContext('2d', {willReadFrequently: true})!.drawImage(image, 0, 0);
    return canvas;
  } finally { image.close(); }
}

/** Old skins leave out whole pictures. Plain ones in the colours of the main window take their place. */
function drawSheet(sheet: string, main: HTMLCanvasElement): HTMLCanvasElement {
  const [width, height] = SHEET_SIZES[sheet], canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', {willReadFrequently: true})!;
  const [r, g, b] = main.getContext('2d')!.getImageData(Math.min(170, main.width - 1), Math.min(80, main.height - 1), 1, 1).data;
  const face = `rgb(${r},${g},${b})`, ink = r + g + b > 380 ? '#000' : '#fff';
  const box = (x: number, y: number, w: number, h: number, fill = face) => {
    context.fillStyle = '#0008'; context.fillRect(x, y, w, h);
    context.fillStyle = fill; context.fillRect(x, y, w - 1, h - 1);
    context.fillStyle = '#fff5'; context.fillRect(x, y, w - 1, 1); context.fillRect(x, y, 1, h - 1);
  };
  const write = (text: string, x: number, y: number, size: number, color = ink) => {
    context.font = `${size}px Arial, sans-serif`; context.fillStyle = color; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(text, x, y);
  };
  if (sheet === 'TEXT') {
    context.fillStyle = '#000'; context.fillRect(0, 0, width, height);
    FONT_ROWS.forEach((row, line) => [...row].forEach((char, i) => write(char.toUpperCase(), i * 5 + 2.5, line * 6 + 3.5, 6, '#0f0')));
  } else if (sheet === 'NUMBERS') {
    context.fillStyle = '#000'; context.fillRect(0, 0, width, height);
    for (let i = 0; i < 10; i++) write(String(i), i * 9 + 4.5, 7, 13, '#0f0');
  } else {
    for (const [own, x, y, w, h, label] of Object.values(SPRITES) as Sprite[]) if (own === sheet) { box(x, y, w, h); if (label) write(label, x + w / 2, y + h / 2 + .5, Math.min(8, h - 2)); }
    if (sheet === 'VOLUME' || sheet === 'BALANCE') for (let i = 0; i < 28; i++) { box(0, i * 15, 68, 13); context.fillStyle = `hsl(${120 - i * 4} 80% 45%)`; context.fillRect(4, i * 15 + 5, 60, 3); }
    if (sheet === 'EQMAIN') for (let i = 0; i < 28; i++) { context.fillStyle = `hsl(${120 - i * 4} 80% 45%)`; context.fillRect(13 + i % 14 * 15 + 5, i < 14 ? 164 : 229, 4, 63); }
    if (sheet === 'EQMAIN') { context.fillStyle = '#0f0'; context.fillRect(115, 294, 1, 19); }
  }
  return canvas;
}

// ── The skins each account keeps in this browser ─────────────────────────────
interface StoredSkin { id: string; owner: string; name: string; data: ArrayBuffer; }

async function store<T>(mode: IDBTransactionMode, run: (skins: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('everload-winamp', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('skins', {keyPath: 'id'}).createIndex('owner', 'owner');
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction('skins', mode), request = run(transaction.objectStore('skins'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally { database.close(); }
}
const id = (owner: string, name: string) => owner + '\n' + name;

export async function listSkins(owner: string): Promise<string[]> {
  const keys = await store('readonly', skins => skins.index('owner').getAllKeys(owner));
  return keys.map(key => String(key).split('\n')[1]).sort((a, b) => a.localeCompare(b));
}
export async function loadSkin(owner: string, name: string): Promise<WinampSkin | null> {
  const saved: StoredSkin | undefined = await store('readonly', skins => skins.get(id(owner, name)));
  return saved ? readWinampSkin(saved.data, name) : null;
}
const same = (a: ArrayBuffer, b: ArrayBuffer) => {
  const one = new Uint8Array(a), two = new Uint8Array(b);
  return one.length === two.length && one.every((value, i) => value === two[i]);
};
/** Only a file that opens as a skin is kept. With `keepBoth`, a different skin with the same name gets a number. */
export async function importSkin(owner: string, file: File, keepBoth = false): Promise<WinampSkin> {
  if (file.size > MAX_FILE) throw new Error('SKIN_SIZE');
  const data = await file.arrayBuffer();
  let name = file.name.replace(/\.[^.]+$/, '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').replace(/_/g, ' ').trim().slice(0, 60) || 'Winamp';
  if (keepBoth) try {
    const base = name;
    const stored = (): Promise<StoredSkin | undefined> => store('readonly', skins => skins.get(id(owner, name)));
    let number = 2;
    for (let saved = await stored(); saved && !same(saved.data, data); saved = await stored()) name = `${base} (${number++})`;
  } catch { throw new Error('SKIN_STORAGE'); }
  const skin = await readWinampSkin(data, name);
  try { await store('readwrite', skins => skins.put({id: id(owner, name), owner, name, data} satisfies StoredSkin)); }
  catch { skin.dispose(); throw new Error('SKIN_STORAGE'); }
  return skin;
}
export async function removeSkin(owner: string, name: string): Promise<void> { await store('readwrite', skins => skins.delete(id(owner, name))); }
