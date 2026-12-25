import { importSkin, listSkins, loadSkin, readPlaylistStyle, readShapes, readVisualizerColors, readWinampSkin, removeSkin } from './winamp-skin';
import { eqFrame, glyph, volumeFrame } from './winamp-skin-sprites';

/** An uncompressed zip with the given files. */
function zip(files: Record<string, Uint8Array>): Uint8Array {
  const parts: number[] = [], directory: number[] = [];
  const number = (value: number, size: number) => Array.from({length: size}, (_, i) => value >>> i * 8 & 255);
  for (const [name, data] of Object.entries(files)) {
    const title = [...new TextEncoder().encode(name)], at = parts.length;
    parts.push(...number(0x04034b50, 4), ...new Array(22).fill(0), ...number(title.length, 2), 0, 0, ...title, ...data);
    directory.push(...number(0x02014b50, 4), ...new Array(16).fill(0), ...number(data.length, 4), ...number(data.length, 4), ...number(title.length, 2), ...new Array(12).fill(0), ...number(at, 4), ...title);
  }
  const count = Object.keys(files).length;
  return new Uint8Array([...parts, ...directory, ...number(0x06054b50, 4), 0, 0, 0, 0, ...number(count, 2), ...number(count, 2), ...number(directory.length, 4), ...number(parts.length, 4), 0, 0]);
}
function bmp(width: number, height: number, [r, g, b]: number[]): Uint8Array {
  const row = Math.ceil(width * 3 / 4) * 4, data = new Uint8Array(54 + row * height), view = new DataView(data.buffer);
  data.set([66, 77]); view.setUint32(2, data.length, true); view.setUint32(10, 54, true); view.setUint32(14, 40, true);
  view.setInt32(18, width, true); view.setInt32(22, height, true); view.setUint16(26, 1, true); view.setUint16(28, 24, true);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([b, g, r], 54 + y * row + x * 3);
  return data;
}

describe('Winamp skins', () => {
  const file = () => zip({'My Skin/Main.bmp': bmp(275, 116, [200, 30, 40]), 'viscolor.txt': new TextEncoder().encode('1,2,3, // background\n4,5,6')});

  it('opens a skin whatever its folder and case, and fills in the missing pictures', async () => {
    const skin = await readWinampSkin(file().buffer as ArrayBuffer, 'red');
    expect(Array.from(skin.pictures['MAIN'].getContext('2d')!.getImageData(9, 9, 1, 1).data)).toEqual([200, 30, 40, 255]);
    expect(skin.pictures['EQMAIN'].height).toBe(315);
    expect(Object.keys(skin.urls)).toContain('PLEDIT');
    expect(skin.visualizer.slice(0, 2)).toEqual(['rgb(1,2,3)', 'rgb(4,5,6)']);
    expect(skin.visualizer.length).toBe(24);
    skin.dispose();
  });
  it('refuses files that are not a skin', async () => {
    await expectAsync(readWinampSkin(new Uint8Array(500).buffer, 'x')).toBeRejectedWithError('SKIN_FORMAT');
    await expectAsync(readWinampSkin(zip({'readme.txt': new Uint8Array(4)}).buffer as ArrayBuffer, 'x')).toBeRejectedWithError('SKIN_FORMAT');
  });
  it('keeps the skins of each account apart', async () => {
    (await importSkin('spec-a', new File([file()], 'Red_One.wsz'))).dispose();
    expect(await listSkins('spec-a')).toEqual(['Red One']);
    expect(await listSkins('spec-b')).toEqual([]);
    expect(await loadSkin('spec-b', 'Red One')).toBeNull();
    const saved = await loadSkin('spec-a', 'Red One');
    expect(saved!.name).toBe('Red One'); saved!.dispose();
    await removeSkin('spec-a', 'Red One');
    expect(await listSkins('spec-a')).toEqual([]);
  });
  it('keeps two different skins with the same name, and the same one only once', async () => {
    const other = zip({'main.bmp': bmp(275, 116, [0, 0, 9])});
    const names: string[] = [];
    for (const data of [file(), other, other, file()]) { const skin = await importSkin('spec-c', new File([data], 'Same.wsz'), true); names.push(skin.name); skin.dispose(); }
    expect(names).toEqual(['Same', 'Same (2)', 'Same (2)', 'Same']);
    expect(await listSkins('spec-c')).toEqual(['Same', 'Same (2)']);
    for (const name of ['Same', 'Same (2)']) await removeSkin('spec-c', name);
  });
  it('reads colours, fonts and shapes without trusting their text', () => {
    expect(readVisualizerColors('')[0]).toBe('rgb(0,0,0)');
    const style = readPlaylistStyle('[Text]\r\nNormal=#FF0000\r\nCurrent=00FF00\r\nNormalBG=url(x)\r\nFont=Comic Sans; color:red');
    expect(style).toEqual({normal: '#FF0000', current: '#00FF00', normalbg: '#000000', selectedbg: '#0000c6', font: 'Comic Sans colorred'});
    expect(readShapes('[Normal]\nNumPoints=4\nPointList=0,0, 10,0, 10,5, 0,5\n[WindowShade]\nNumPoints=0')).toEqual({main: "path('M0 0L10 0L10 5L0 5Z')"});
  });
  it('finds slider pictures and letters where the format puts them', () => {
    expect(volumeFrame('VOLUME', 1)).toEqual(['VOLUME', 0, 405, 68, 13]);
    expect(eqFrame(.5)).toEqual(['EQMAIN', 13, 229, 14, 63]);
    expect(glyph('Á')).toEqual([0, 0]); expect(glyph('ñ')).toEqual([13, 0]); expect(glyph('7')).toEqual([7, 1]); expect(glyph(' ')).toEqual([30, 0]); expect(glyph('日')).toEqual([3, 2]);
  });
});
