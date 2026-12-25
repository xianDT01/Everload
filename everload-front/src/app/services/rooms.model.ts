import { MusicMetadataDto } from './music.service';

export interface RoomTrack {
  path: string; title: string; artist?: string | null; album?: string | null; duration: number;
  source: 'nas' | 'ytmusic' | 'youtube'; nasPathId?: number | null; coverUrl?: string | null;
}
export interface RoomItem { id: string; track: RoomTrack; addedBy: string; addedAt: number; votes: string[]; }
export interface RoomMember { username: string; avatarUrl?: string | null; }
export interface RoomMessage { id: string; sender: string; avatarUrl?: string | null; type: 'TEXT' | 'STICKER'; content: string; sentAt: number; }
export interface RoomReaction { sender: string; type: 'TEXT' | 'STICKER'; content: string; }
export interface RoomView {
  id: string; name: string; emoji: string; permanent: boolean; open: boolean; owner: string;
  current: RoomItem | null; paused: boolean; position: number; startedAt: number; now: number;
  queue: RoomItem[]; members: RoomMember[]; skipVotes: string[]; skipNeeded: number; revision: number;
}
export interface RoomCard {
  id: string; name: string; emoji: string; permanent: boolean; open: boolean; owner: string;
  current: RoomTrack | null; playing: boolean; queued: number; members: RoomMember[];
}
export interface RoomSettings { name?: string; emoji?: string; permanent?: boolean; open?: boolean; }

/** What the server needs to know about a song, or null when only this device could play it. */
export function toRoomTrack(track: MusicMetadataDto, pathId: number): RoomTrack | null {
  const online = track.source === 'youtube' || track.source === 'ytmusic';
  const nasPathId = track.nasPathId ?? pathId;
  if (!track.path || track.source === 'local' || (!online && !(nasPathId > 0))) return null;
  return {
    path: track.path, title: track.title || track.name || track.path, artist: track.artist || null, album: track.album || null,
    duration: track.duration || 0, source: online ? track.source as 'youtube' | 'ytmusic' : 'nas',
    nasPathId: online ? null : nasPathId,
    coverUrl: online && track.thumbnailUrl?.startsWith('https://') ? track.thumbnailUrl : null,
  };
}

export function fromRoomTrack(track: RoomTrack): MusicMetadataDto {
  return {
    name: track.title, path: track.path, directory: false, size: 0, lastModified: '', title: track.title,
    artist: track.artist || '', album: track.album || '', duration: track.duration, format: '', hasCover: true, bpm: 0,
    source: track.source, nasPathId: track.nasPathId ?? undefined, thumbnailUrl: track.coverUrl ?? undefined,
  };
}

export interface ServerEvent { name: string; data: string; }

/** Splits a text/event-stream into events, whatever the size of the pieces that arrive. */
export class EventStreamParser {
  private rest = '';

  push(chunk: string): ServerEvent[] {
    const blocks = (this.rest + chunk).split(/\r?\n\r?\n/);
    this.rest = blocks.pop() ?? '';
    return blocks.map(block => {
      let name = 'message';
      const data: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) name = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      return { name, data: data.join('\n') };
    }).filter(event => event.data);
  }
}
