import { sizedPhoto } from './photo-size';

describe('sizedPhoto', () => {
  it('asks the server for small photos and leaves the rest alone', () => {
    expect(sizedPhoto('/api/music/artist-auto-image/ana.jpg')).toBe('/api/music/artist-auto-image/ana.jpg?w=320');
    expect(sizedPhoto('https://home/api/artists/image/a.png?v=2', 240)).toBe('https://home/api/artists/image/a.png?v=2&w=240');
    expect(sizedPhoto('/api/artists/image/a.png?w=120')).toBe('/api/artists/image/a.png?w=120');
    expect(sizedPhoto('https://cdn.example/a.jpg')).toBe('https://cdn.example/a.jpg');
    expect(sizedPhoto(undefined)).toBe('');
  });
});
