export type LibraryMode = 'list' | 'compact' | 'grid';
export interface LibraryView { mode: LibraryMode; cover: number }
export const COVER_MIN = 110, COVER_MAX = 260;
const KEY = 'modern_library_view';

/** How this browser shows the library. */
export function readLibraryView(): LibraryView {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      mode: ['list', 'compact', 'grid'].includes(saved?.mode) ? saved.mode : 'list',
      cover: Number.isFinite(saved?.cover) ? Math.min(COVER_MAX, Math.max(COVER_MIN, saved.cover)) : 170
    };
  } catch { return {mode: 'list', cover: 170}; }
}
export function saveLibraryView(view: LibraryView): void {
  try { localStorage.setItem(KEY, JSON.stringify(view)); } catch { /* It still applies until the page is closed. */ }
}
