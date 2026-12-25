export interface ChatSticker { id: string; label: string; src: string; /** Audio address of stickers with sound. */ sound?: string; }

export const CHAT_STICKERS: readonly ChatSticker[] = [
  ['temazo', 'TEMAZO'], ['play', 'DALE PLAY'], ['repeat', 'EN BUCLE'], ['brutal', 'BRUTAL'],
  ['thanks', 'GRACIAS'], ['top', 'TOP'], ['lol', 'LOL'], ['gg', 'GG'],
  ['hello', 'HOLA'], ['offline', 'OFFLINE'], ['night', 'BUENAS NOCHES'], ['letsgo', 'VAMOS'],
  ['wow', 'WOW'], ['ok', 'TODO OK'], ['love', 'LOVE IT'], ['vibes', 'GOOD VIBES']
].map(([id, label]) => ({id, label, src: `assets/images/chat-stickers/${id}.svg`}));

export function chatSticker(id: string): ChatSticker | undefined {
  return CHAT_STICKERS.find(sticker => sticker.id === id) ||
    (/^(custom|sounds)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ?
      {id, label:'Sticker', src:`/api/chat/stickers/media/${id}`, ...(id.startsWith('sounds-') && {sound:`/api/chat/stickers/media/${id}/sound`})} : undefined);
}
