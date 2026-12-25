import { StickerLibraryComponent } from './sticker-library.component';
import { PersonalStickersService, StickerPack } from './personal-stickers.service';
import { CHAT_STICKERS, chatSticker, ChatSticker } from './chat-expression-catalog';

const sticker = (n: number, kind = 'custom'): ChatSticker => {
  const id = `${kind}-${String(n).repeat(8)}-1111-4111-8111-111111111111`;
  return {...chatSticker(id)!, label: 'Sticker ' + n};
};
const [one, two, loose] = [sticker(1), sticker(2), sticker(3)];

describe('Sticker library', () => {
  let library: jasmine.SpyObj<PersonalStickersService>;
  let view: StickerLibraryComponent;
  let packs: StickerPack[];
  let items: ChatSticker[];
  const file = (name: string) => new File(['a'], name);
  const source = (size: number, title = 'Shin-chan') => ({title, size, sticker: async (i: number) => ({visual: file(i + '.webp')})});

  beforeEach(async () => {
    localStorage.clear();
    items = [one, two, loose];
    packs = [{id: 1, name: 'Animales', shared: false, stickers: [two.id, one.id]}];
    library = jasmine.createSpyObj('library', ['list', 'packs', 'upload', 'remove', 'move', 'createPack', 'changePack', 'removePack', 'changeSound', 'openPack', 'openArchive']);
    library.list.and.callFake(async () => items); library.packs.and.callFake(async () => packs);
    library.upload.and.resolveTo(); library.remove.and.resolveTo(); library.move.and.resolveTo(); library.removePack.and.resolveTo();
    library.createPack.and.callFake(async (name, shared) => { const pack = {id: 9, name, shared, stickers: []}; packs = [...packs, pack]; return pack; });
    view = new StickerLibraryComponent(library); view.username = 'Alice'; view.ngOnChanges(); view.ngOnInit(); await view.load();
  });
  afterEach(() => { view.ngOnDestroy(); localStorage.clear(); });

  it('shows each pack apart in its own order, and loose stickers alone', () => {
    expect(view.visible).toEqual([...CHAT_STICKERS]);
    view.show(1); expect(view.visible).toEqual([two, one]);
    view.show('mine'); expect(view.visible).toEqual([loose]);
    expect(view.cover(packs[0])).toBe(two.src);
  });

  it('searches every pack at once by label and pack name', () => {
    view.query = 'sticker 1'; expect(view.visible).toEqual([one]);
    view.query = 'ánimales'; expect(view.visible).toEqual([one, two]);
    view.query = 'dale play'; expect(view.visible.map(item => item.id)).toEqual(['play']);
  });

  it('remembers recent stickers per account and skips ones no longer owned', async () => {
    const sent = jasmine.createSpy(); view.stickerSelected.subscribe(sent);
    view.choose(one); view.choose(CHAT_STICKERS[0]); view.choose(one);
    expect(sent).toHaveBeenCalledTimes(3);
    view.show('recent'); expect(view.visible).toEqual([one, CHAT_STICKERS[0]]);
    items = [two]; packs = []; await view.load(); expect(view.visible).toEqual([CHAT_STICKERS[0]]);
    view.username = 'Bob'; view.ngOnChanges(); expect(view.recents).toEqual([]); expect(view.collection).toEqual([]);
  });

  it('ignores a late response after closing and offers retry when loading fails', async () => {
    let resolve!: (value: ChatSticker[]) => void;
    library.list.and.returnValue(new Promise(done => resolve = done));
    const loading = view.load(); view.ngOnDestroy(); resolve([]); await loading;
    expect(view.collection.length).toBe(3);
    library.list.and.rejectWith(new Error('offline')); await view.load(); expect(view.error).toBe('CHAT.STICKER_LOAD_ERROR');
    library.list.and.resolveTo(items); await view.load(); expect(view.error).toBe('');
  });

  it('adds image and audio together to the open pack, and keeps going after a failure', async () => {
    view.show(1); view.toggleAdd(); expect(view.target).toBe(1);
    const [image, audio, bad] = [file('hola.png'), file('hola.mp3'), file('bad.png')];
    library.upload.and.callFake(async item => { if (item.visual === bad) throw new Error('format'); return {} as any; });
    await view.importFiles([bad, image, audio]);
    expect(library.upload.calls.allArgs()).toEqual([[{visual: bad}, 1], [{visual: image, audio}, 1]]);
    expect(view.error).toBe('CHAT.STICKER_IMPORT_ERROR'); expect(view.working).toBeFalse(); expect(view.shelf).toBe(1); expect(view.adding).toBeFalse();
  });

  it('explains an audio on its own and refuses huge batches', async () => {
    await view.importFiles([file('solo.mp3')]); expect(view.error).toBe('CHAT.STICKER_AUDIO_ALONE');
    await view.importFiles(Array.from({length: 201}, () => file('a.png'))); expect(view.error).toBe('CHAT.STICKER_BATCH_LIMIT');
    expect(library.upload).not.toHaveBeenCalled();
  });

  it('creates a private pack from loose files and a shareable one from a whole pack', async () => {
    view.target = 'new'; view.newName = ' Memes '; await view.importFiles([file('a.png')]);
    expect(library.createPack).toHaveBeenCalledWith('Memes', false); expect(library.upload.calls.mostRecent().args[1]).toBe(9); expect(view.shelf).toBe(9);
    library.openArchive.and.resolveTo(source(3)); await view.importFiles([file('x.wastickers')]);
    expect(library.createPack).toHaveBeenCalledWith('Shin-chan', true); expect(library.upload).toHaveBeenCalledTimes(4);
  });

  it('leaves no empty pack behind when nothing could be imported', async () => {
    library.openArchive.and.resolveTo(source(2)); library.upload.and.rejectWith(new Error('full'));
    await view.importFiles([file('x.zip')]);
    expect(library.removePack).toHaveBeenCalledOnceWith(9); expect(view.error).toBe('CHAT.STICKER_IMPORT_ERROR');
    library.openArchive.and.rejectWith(new Error('damaged')); await view.importFiles([file('x.zip')]); expect(view.error).toBe('CHAT.STICKER_ARCHIVE_ERROR');
  });

  it('imports a Signal link and explains other links', async () => {
    view.link = 'https://www.sigstick.com/pack/abc'; await view.importLink(); expect(view.error).toBe('CHAT.STICKER_LINK_SIGSTICK');
    view.link = 'https://example.test/pack'; await view.importLink(); expect(view.error).toBe('CHAT.STICKER_LINK_INVALID');
    const link = view.link = `https://signal.art/addstickers/#pack_id=${'a'.repeat(32)}&pack_key=${'b'.repeat(64)}`;
    library.openPack.and.rejectWith(new Error('offline')); await view.importLink();
    expect(view.error).toBe('CHAT.STICKER_LINK_ERROR'); expect(view.link).toBe(link);
    library.openPack.and.resolveTo(source(40)); await view.importLink();
    expect(library.upload).toHaveBeenCalledTimes(40); expect(view.link).toBe(''); expect(view.error).toBe('');
  });

  it('selects instead of sending while editing, and changes sound in place', async () => {
    const sent = jasmine.createSpy(); view.stickerSelected.subscribe(sent);
    view.show(1); view.toggleEdit(); view.choose(two); expect(sent).not.toHaveBeenCalled(); expect(view.selected).toBe(two);
    const loud = sticker(4, 'sounds'); expect(loud.sound).toContain('/sound');
    library.changeSound.and.callFake(async () => { items = [one, loud, loose]; packs = [{...packs[0], stickers: [loud.id, one.id]}]; return loud; });
    const audio = file('a.mp3'); await view.changeSound({files: [audio], value: 'x'} as unknown as HTMLInputElement);
    expect(library.changeSound).toHaveBeenCalledWith(two.id, audio); expect(view.selected).toBe(loud); expect(view.visible).toEqual([loud, one]);
    library.changeSound.and.rejectWith(new Error('format')); await view.changeSound(null); expect(view.error).toBe('CHAT.STICKER_SOUND_ERROR');
  });

  it('renames, orders, moves and removes, and returns to loose stickers when the pack goes', async () => {
    library.changePack.and.resolveTo(packs[0]);
    view.show(1); view.toggleEdit(); view.packName = 'Animales'; await view.rename(); expect(library.changePack).not.toHaveBeenCalled();
    view.packName = 'Bichos'; await view.rename(); expect(library.changePack).toHaveBeenCalledWith(1, {name: 'Bichos'});
    await view.shift(1); expect(library.changePack).toHaveBeenCalledWith(1, {position: 1});
    view.choose(two); await view.move('mine'); expect(library.move).toHaveBeenCalledWith(two.id, null);
    view.newName = 'Otro'; await view.move('new'); expect(library.move).toHaveBeenCalledWith(two.id, 9);
    library.remove.and.rejectWith(new Error('offline')); await view.removeSticker(); expect(view.error).toBe('CHAT.STICKER_CHANGE_ERROR');
    library.removePack.and.callFake(async () => { packs = []; });
    await view.removePack(); expect(view.shelf).toBe('mine'); expect(view.editing).toBeFalse(); expect(view.error).toBe('');
  });
});
