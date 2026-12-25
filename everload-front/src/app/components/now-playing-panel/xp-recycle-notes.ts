export interface DeletedNote { id: string; name: string; content: string; deletedAt: number }
const key = (owner: string) => `everload.windows.papelera.${owner}`;

/** Notes live in this browser, and so does what is deleted from them. */
export function readDeletedNotes(owner: string): DeletedNote[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key(owner)) || '[]');
    return Array.isArray(saved) ? saved.filter(note => typeof note?.id === 'string' && typeof note.name === 'string' && typeof note.content === 'string' && Number.isFinite(note.deletedAt)) : [];
  } catch { return []; }
}
/** False if the browser has no room: then the note must not be deleted. */
export function writeDeletedNotes(owner: string, notes: DeletedNote[]): boolean {
  try { localStorage.setItem(key(owner), JSON.stringify(notes)); return true; } catch { return false; }
}
