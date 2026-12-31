import type { MusicMetadataDto } from '../../services/music.service';

export type ExplorerView = 'thumbs' | 'tiles' | 'icons' | 'list' | 'details';
export type SortKey = 'name' | 'size' | 'type' | 'date' | 'artist' | 'length';
export interface Place { pathId: number | null; sub: string; }
export interface Favourite extends Place { name: string; }
export interface ExplorerSettings { view: ExplorerView; sort: SortKey; down: boolean; side: 'tasks' | 'folders'; status: boolean; closed: string[]; favourites: Favourite[]; }

export const VIEWS: ExplorerView[] = ['thumbs', 'tiles', 'icons', 'list', 'details'];
export const SORTS: SortKey[] = ['name', 'size', 'type', 'date', 'artist', 'length'];

/** Reads the stored preferences, ignoring whatever is damaged. */
export function readExplorerSettings(raw: string | null): ExplorerSettings {
  let saved: any;
  try { saved = JSON.parse(raw || '{}'); } catch { saved = {}; }
  const favourites = Array.isArray(saved?.favourites) ? saved.favourites : [];
  return {
    view: VIEWS.includes(saved?.view) ? saved.view : 'tiles', sort: SORTS.includes(saved?.sort) ? saved.sort : 'name', down: saved?.down === true,
    side: saved?.side === 'folders' ? 'folders' : 'tasks', status: saved?.status !== false,
    closed: Array.isArray(saved?.closed) ? saved.closed.filter((name: unknown) => typeof name === 'string') : [],
    favourites: favourites.filter((item: any) => Number.isFinite(item?.pathId) && typeof item.sub === 'string' && typeof item.name === 'string').slice(0, 50)
  };
}

export const parts = (path: string): string[] => path.split(/[/\\]/).filter(Boolean);
export const parentOf = (path: string): string => parts(path).slice(0, -1).join('/');
export const samePlace = (a: Place, b: Place): boolean => a.pathId === b.pathId && a.sub === b.sub;

export function extension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : '';
}

/** The server gives "dd/MM/yyyy HH:mm", which does not sort as text. */
export function dateKey(text: string): string {
  const found = /^(\d\d)\/(\d\d)\/(\d{4})(.*)$/.exec(text || '');
  return found ? found[3] + found[2] + found[1] + found[4] : text || '';
}

export function sortItems(items: MusicMetadataDto[], key: SortKey, down: boolean): MusicMetadataDto[] {
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const compare: Record<SortKey, (a: MusicMetadataDto, b: MusicMetadataDto) => number> = {
    name: () => 0, size: (a, b) => a.size - b.size, length: (a, b) => (a.duration || 0) - (b.duration || 0),
    type: (a, b) => names.compare(extension(a.name), extension(b.name)), artist: (a, b) => names.compare(a.artist || '', b.artist || ''),
    date: (a, b) => {
      const [one, two] = [dateKey(a.lastModified), dateKey(b.lastModified)];
      if (one === two) return 0;
      return one < two ? -1 : 1;
    }
  };
  // Folders always stay before the songs.
  return [...items].sort((a, b) => Number(b.directory) - Number(a.directory)
    || (compare[key](a, b) || names.compare(a.name, b.name)) * (down ? -1 : 1));
}

/** "Name", "Name (2)", "Name (3)"… the first one that is free. */
export function freeName(name: string, taken: string[]): string {
  const used = new Set(taken.map(item => item.toLowerCase()));
  let next = name;
  for (let count = 2; used.has(next.toLowerCase()); count++) next = `${name} (${count})`;
  return next;
}

export function fileSize(bytes: number, language: string): string {
  const unit = [1024, 1048576, 1073741824].filter(size => bytes >= size).length;
  return `${(bytes / 1024 ** unit).toLocaleString(language || 'es', { maximumFractionDigits: unit > 1 ? 1 : 0 })} ${['bytes', 'KB', 'MB', 'GB'][unit]}`;
}

export function clock(seconds: number): string {
  if (!(seconds > 0)) return '';
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)];
  return (hours ? `${hours}:${String(minutes).padStart(2, '0')}` : `${minutes}`) + `:${String(rest).padStart(2, '0')}`;
}
