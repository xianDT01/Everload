import { MusicMetadataDto, MusicService, RecapDto, RecapSong, YTMUSIC_PATH_ID } from '../../../../services/music.service';

export type SceneId = 'intro' | 'minutes' | 'discover' | 'quiz' | 'song' | 'songs' | 'artist' | 'artists' | 'album' | 'clock' | 'months' | 'persona' | 'end';
export type Persona = 'EXPLORER' | 'LOYAL' | 'REPEAT' | 'OWL' | 'EARLY' | 'CONSTANT' | 'ECLECTIC';
export interface Scene { id: SceneId; seconds: number; /** What plays during it. */ song: RecapSong | null; }

/** A song of the year as the player understands it. */
export function recapTrack(music: MusicService, song: RecapSong): MusicMetadataDto {
  const online = song.nasPathId === YTMUSIC_PATH_ID;
  return {
    name: song.title, path: song.trackPath, directory: false, size: 0, lastModified: '', title: song.title, artist: song.artist, album: song.album,
    duration: 0, format: '', hasCover: true, bpm: 0, source: online ? 'ytmusic' : 'nas', nasPathId: song.nasPathId ?? 0,
    thumbnailUrl: online ? music.getCoverUrl(0, song.trackPath, 'ytmusic') : undefined,
  };
}

/** The scenes this year has data for, in the order they are told. */
export function scenes(year: RecapDto): Scene[] {
  const top = year.topSongs, artist = year.topArtists[0], album = year.topAlbums[0];
  const pick = (index: number) => top[Math.min(index, top.length - 1)] ?? year.first;
  const list: (Scene | false)[] = [
    { id: 'intro', seconds: 5, song: pick(4) },
    { id: 'minutes', seconds: 7, song: pick(4) },
    { id: 'discover', seconds: 7, song: pick(3) },
    top.length > 3 && { id: 'quiz', seconds: 14, song: pick(3) },
    top.length > 0 && { id: 'song', seconds: 9, song: top[0] },
    top.length > 2 && { id: 'songs', seconds: 9, song: top[0] },
    !!artist && { id: 'artist', seconds: 8, song: artist.song },
    year.topArtists.length > 2 && { id: 'artists', seconds: 8, song: artist.song },
    !!album && { id: 'album', seconds: 7, song: album.song },
    { id: 'clock', seconds: 8, song: pick(1) },
    { id: 'months', seconds: 8, song: pick(1) },
    { id: 'persona', seconds: 9, song: pick(2) },
    { id: 'end', seconds: 0, song: top[0] ?? year.first },
  ];
  return list.filter((scene): scene is Scene => !!scene);
}

/** The kind of listener these numbers describe. */
export function persona(year: RecapDto): Persona {
  const plays = Math.max(year.plays, 1);
  const between = (from: number, to: number) => year.hours.slice(from, to).reduce((sum, value) => sum + value, 0) / plays;
  if (between(0, 6) + between(23, 24) >= .3) return 'OWL';
  if ((year.topArtists[0]?.plays ?? 0) / plays >= .3) return 'LOYAL';
  if ((year.topSongs[0]?.plays ?? 0) / plays >= .12) return 'REPEAT';
  if (between(5, 10) >= .35) return 'EARLY';
  if (year.newArtists >= 15 && year.newArtists / Math.max(year.artists, 1) >= .5) return 'EXPLORER';
  return year.streak >= 21 ? 'CONSTANT' : 'ECLECTIC';
}

/** Three of the most played songs, the first one among them, always in the same order for the same year. */
export function quizOptions(year: RecapDto): RecapSong[] {
  const options = year.topSongs.slice(1, 3);
  options.splice(year.plays % 3, 0, year.topSongs[0]);
  return options;
}

export interface CardText { title: string; year: string; minutes: string; minutesLabel: string; songsLabel: string; artistsLabel: string; persona: string; songs: string[]; artists: string[]; }

/** The picture to share, 1080 × 1920. The cover is optional: some sites do not let their pictures be copied. */
export function drawCard(canvas: HTMLCanvasElement, text: CardText, cover: ImageBitmap | null): void {
  canvas.width = 1080; canvas.height = 1920;
  const pen = canvas.getContext('2d')!;
  const font = (size: number, weight = 800) => { pen.font = `${weight} ${size}px system-ui, sans-serif`; };
  const fit = (value: string, width: number) => {
    if (pen.measureText(value).width <= width) return value;
    let letters = Array.from(value);
    while (letters.length && pen.measureText(letters.join('') + '…').width > width) letters = letters.slice(0, -1);
    return letters.join('') + '…';
  };
  const back = pen.createLinearGradient(0, 0, 1080, 1920);
  back.addColorStop(0, '#5b1bff'); back.addColorStop(.5, '#e0218a'); back.addColorStop(1, '#ff7a1a');
  pen.fillStyle = back; pen.fillRect(0, 0, 1080, 1920);
  pen.fillStyle = 'rgba(255,255,255,.09)';
  for (const [x, y, radius] of [[980, 180, 330], [60, 900, 260], [940, 1720, 420]]) { pen.beginPath(); pen.arc(x, y, radius, 0, 7); pen.fill(); }
  pen.fillStyle = '#fff'; pen.textBaseline = 'alphabetic';
  font(46); pen.fillText(fit(text.title, 900), 90, 150);
  font(210, 900); pen.fillText(text.year, 78, 345);
  pen.save(); pen.beginPath(); pen.roundRect(90, 420, 520, 520, 44); pen.clip();
  pen.fillStyle = 'rgba(0,0,0,.28)'; pen.fillRect(90, 420, 520, 520);
  if (cover) {
    const side = Math.min(cover.width, cover.height);
    pen.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, 90, 420, 520, 520);
  } else { pen.fillStyle = '#fff'; font(240); pen.textAlign = 'center'; pen.fillText('♪', 350, 765); pen.textAlign = 'left'; }
  pen.restore();
  pen.fillStyle = '#fff'; font(96, 900); pen.fillText(fit(text.minutes, 370), 650, 560); font(36, 600); pen.fillText(fit(text.minutesLabel, 370), 650, 612);
  font(48, 900); wrap(text.persona, 370).slice(0, 3).forEach((line, index) => pen.fillText(line, 650, 790 + index * 56));
  list(text.songsLabel, text.songs, 1050); list(text.artistsLabel, text.artists, 1455);
  font(40, 900); pen.fillText('EverLoad', 90, 1850);

  function wrap(value: string, width: number): string[] {
    const lines: string[] = [];
    for (const word of value.split(' ')) {
      const longer = lines.length ? lines[lines.length - 1] + ' ' + word : word;
      if (lines.length && pen.measureText(longer).width <= width) lines[lines.length - 1] = longer; else lines.push(word);
    }
    return lines.map(line => fit(line, width));
  }
  function list(label: string, rows: string[], top: number): void {
    if (!rows.length) return;
    font(38, 700); pen.globalAlpha = .85; pen.fillText(fit(label, 900), 90, top); pen.globalAlpha = 1;
    font(46, 800); rows.slice(0, 5).forEach((row, index) => pen.fillText(fit(`${index + 1}  ${row}`, 900), 90, top + 66 + index * 62));
  }
}
