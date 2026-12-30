import { TranslateService } from '@ngx-translate/core';
import { AutoPlaylistDto, MusicMetadataDto } from '../../../../services/music.service';

/** Songs of a playlist ready to be queued from [index]; the ones whose file is gone are left out. */
export function playlistQueue(pl: any, index: number, fallbackPathId: number | null | undefined, editable: boolean):
  { pathId: number; tracks: MusicMetadataDto[]; index: number } | null {
  const playable = (pl?.tracks ?? [])
    .map((track: any, originalIndex: number) => ({ track, originalIndex }))
    .filter(({ track }: any) => track.available !== false);
  if (!playable.length) return null;
  const nextIndex = playable.findIndex(({ originalIndex }: any) => originalIndex >= index);
  const start = nextIndex < 0 ? playable.length - 1 : nextIndex;
  const pathId = playable[start].track.nasPathId ?? fallbackPathId ?? pl.tracks.find((t: any) => t.nasPathId != null)?.nasPathId ?? 0;
  const playlist = editable ? { id: pl.id, name: pl.name } : undefined;
  const tracks = playable.map(({ track: t }: any) => ({
    name: t.title, path: t.trackPath, directory: false, size: 0,
    lastModified: '', title: t.title, artist: t.artist, album: t.album,
    duration: t.durationSeconds ?? 0, format: '', hasCover: false, bpm: 0,
    source: t.source || 'nas', nasPathId: t.nasPathId ?? pathId,
    available: t.available, playlistTrackId: t.id, playlist, mixList: pl.id == null ? undefined : String(pl.id)
  }));
  return { pathId, tracks, index: start };
}

/** An automatic playlist in the shape of the others; the server only names its kind. */
export function autoPlaylistView(list: AutoPlaylistDto, translate: TranslateService) {
  return {
    id: `auto:${list.id}:${list.detail ?? ''}`, auto: true, kind: list.id, tracks: list.tracks,
    name: translate.instant('AUTO.' + list.id.toUpperCase(), { artist: list.detail })
  };
}
