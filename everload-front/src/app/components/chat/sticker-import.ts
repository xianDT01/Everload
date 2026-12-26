import { inflate, ZipEntry, zipEntries } from '../../services/zip';
import { fileKind } from './sticker-media';

export const MAX_BATCH = 200;
/** One sticker to import: an image or video and, optionally, the audio that goes with it. */
export interface StickerSource { visual: File; audio?: File; }
export interface StickerPackSource { title: string; size: number; sticker(index: number): Promise<StickerSource>; }

const base = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase();

/** Pairs each audio with the image of the same name; a single image and a single audio always go together. */
export function pairFiles(files: File[]): {stickers: StickerSource[]; unused: number} {
  const visuals = files.filter(file => ['image', 'video'].includes(fileKind(file) || ''));
  const audios = files.filter(file => fileKind(file) === 'audio');
  const byName = new Map(audios.map(file => [base(file.name), file]));
  const stickers = visuals.map(visual => {
    const audio = visuals.length === 1 && audios.length === 1 ? audios[0] : byName.get(base(visual.name));
    return audio ? {visual, audio} : {visual};
  });
  const used = new Set(stickers.map(sticker => sticker.audio));
  return {stickers, unused: files.length - visuals.length - audios.filter(file => used.has(file)).length};
}

/** Reads .zip and .wastickers files, the format WhatsApp sticker apps export. */
export async function openArchive(file: File): Promise<StickerPackSource> {
  if (file.size > 104857600) throw new Error('STICKER_ARCHIVE');
  const data = new Uint8Array(await file.arrayBuffer());
  const entries = zipEntries(data, 'STICKER_ARCHIVE').filter(entry => !/(?:(?:^|\/)(?:\.|__MACOSX))|(?:\/$)/.test(entry.name));
  const read = async (entry: ZipEntry) => {
    const name = entry.name.split('/').pop()!;
    return new File([await inflate(data, entry, 'STICKER_ARCHIVE')], name);
  };
  const fallback = file.name.replace(/\.[^.]+$/, '');
  const titleEntry = entries.find(entry => /(^|\/)title\.txt$/i.test(entry.name) && entry.size < 1000);
  const title = titleEntry ? (await (await read(titleEntry)).text()) : fallback;

  // In .wastickers the stickers are WebP and the only PNG is the pack icon.
  const isWhatsapp = /\.wastickers$/i.test(file.name) || !!titleEntry;
  const webpOnly = isWhatsapp && entries.some(entry => /\.webp$/i.test(entry.name));
  const wanted = entries.filter(entry => !webpOnly || !/\.(png|jpe?g)$/i.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));
  const placeholders = wanted.map(entry => new File([], entry.name));
  const {stickers} = pairFiles(placeholders);
  if (!stickers.length) throw new Error('STICKER_ARCHIVE');
  const entryOf = new Map(placeholders.map((item, index) => [item, wanted[index]]));
  return {
    title: cleanName(title) || cleanName(fallback) || 'Stickers', size: Math.min(stickers.length, MAX_BATCH),
    sticker: async index => {
      const {visual, audio} = stickers[index];
      return {visual: await read(entryOf.get(visual)!), ...(audio && {audio: await read(entryOf.get(audio)!)})};
    }
  };
}

export function cleanName(value: string): string {
  return value.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
}
