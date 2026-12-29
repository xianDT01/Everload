/** What this device tells the person about. */
export interface NoticePreferences { chat: boolean; rooms: boolean; sound: boolean; quiet: boolean; from: string; until: string }

const KEY = 'everload_notices';
const USUAL: NoticePreferences = { chat: true, rooms: true, sound: false, quiet: false, from: '23:00', until: '08:00' };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function readNotices(): NoticePreferences {
  let saved: Partial<NoticePreferences> | null = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* Something else wrote there. */ }
  const read = { ...USUAL, ...saved };
  return { ...read, from: TIME.test(read.from) ? read.from : USUAL.from, until: TIME.test(read.until) ? read.until : USUAL.until };
}

export function saveNotices(notices: NoticePreferences): void { localStorage.setItem(KEY, JSON.stringify(notices)); }

/** The quiet hours can go over midnight; the last minute is already outside. */
export function isQuiet(notices: NoticePreferences, now = new Date()): boolean {
  if (!notices.quiet || notices.from === notices.until) return false;
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return notices.from < notices.until ? time >= notices.from && time < notices.until : time >= notices.from || time < notices.until;
}

export function wantsNotice(kind: 'chat' | 'rooms' | 'sound'): boolean {
  const notices = readNotices();
  return notices[kind] && !isQuiet(notices);
}

let context: AudioContext | undefined;
/** Two soft notes. The browser keeps quiet until the person has touched the page. */
export function playNoticeSound(): void {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    const start = context.currentTime + 0.02;
    [660, 880].forEach((pitch, index) => {
      const at = start + index * 0.12, note = context!.createOscillator(), volume = context!.createGain();
      note.frequency.value = pitch;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(0.13, at + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      note.connect(volume).connect(context!.destination);
      note.start(at);
      note.stop(at + 0.42);
    });
  } catch { /* Without sound the notice is still seen. */ }
}
