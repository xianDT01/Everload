import { ChatMessageDto } from '../../services/chat.service';

/** Colours of the chat; the names of the first ones come from when they were whole themes. */
export const CHAT_COLORS = [
  { id: 'everload', label: 'CHAT.COLOR_TURQUOISE', color: '#7be0d3' },
  { id: 'rosa', label: 'CHAT.COLOR_PINK', color: '#ff7f98' },
  { id: 'discord', label: 'CHAT.COLOR_VIOLET', color: '#a5a2ff' },
  { id: 'naranja', label: 'CHAT.COLOR_ORANGE', color: '#ffb067' },
  { id: 'telegram', label: 'CHAT.COLOR_BLUE', color: '#7cc4ff' },
  { id: 'whatsapp', label: 'CHAT.COLOR_GREEN', color: '#6fdc98' }
];
export const chatColor = (id: string | null): typeof CHAT_COLORS[number] => CHAT_COLORS.find(one => one.id === id) ?? CHAT_COLORS[0];

/** The same ones that the server takes. */
export const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '🎵', '👏'];

const PEOPLE = ['#ffb067', '#c79bff', '#7cc4ff', '#7be0d3', '#ff94b4', '#ffd86b', '#9be37d', '#ff9d7a'];
/** Everybody keeps the same colour in every conversation. */
export function personColor(name: string | null | undefined): string {
  let sum = 0;
  for (const letter of (name || '').toLowerCase()) sum = (sum * 31 + letter.codePointAt(0)!) >>> 0;
  return PEOPLE[sum % PEOPLE.length];
}

/** What can change in messages that are already on screen. */
export const sameMessages = (a: ChatMessageDto[], b: ChatMessageDto[]): boolean => print(a) === print(b);
const print = (list: ChatMessageDto[]): string => JSON.stringify(list.map(one =>
  [one.id, one.content, one.edited, one.replyToId, one.replyToContent, one.senderUsername, one.senderAvatarUrl, one.reactions]));
