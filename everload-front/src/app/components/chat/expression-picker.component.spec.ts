import { ExpressionPickerComponent } from './expression-picker.component';
import { CHAT_STICKERS, chatSticker } from './chat-expression-catalog';
import { CHAT_EMOJIS } from './chat-emoji-catalog';
import { PersonalStickersService } from './personal-stickers.service';

describe('Chat expressions', () => {
  let picker: ExpressionPickerComponent;
  beforeEach(() => { localStorage.clear(); picker = new ExpressionPickerComponent(jasmine.createSpyObj<PersonalStickersService>('library',['list','upload','remove'])); picker.username = 'Demo'; picker.ngOnChanges(); });
  afterEach(() => localStorage.clear());

  it('offers more than 350 unique emojis and sixteen local original stickers', () => {
    expect(CHAT_EMOJIS.length).toBeGreaterThan(350);
    expect(new Set(CHAT_EMOJIS.map(item => item.value)).size).toBe(CHAT_EMOJIS.length);
    expect(CHAT_STICKERS.length).toBe(16);
    for (const sticker of CHAT_STICKERS) expect(sticker.src).toBe('assets/images/chat-stickers/' + sticker.id + '.svg');
    expect(chatSticker('../../private')).toBeUndefined();
    expect(chatSticker('https://untrusted.invalid/image')).toBeUndefined();
  });

  it('searches names without accents across categories and by emoji', () => {
    picker.query = 'musica'; expect(picker.filteredEmojis.some(item => item.value === '🎵')).toBeTrue();
    picker.query = 'música'; expect(picker.filteredEmojis.some(item => item.value === '🎵')).toBeTrue();
    picker.query = '😂'; expect(picker.filteredEmojis.length).toBe(1);
    picker.query = 'does-not-exist'; expect(picker.filteredEmojis).toEqual([]);
    picker.query = 'play'; expect(picker.filteredStickers.map(item => item.id)).toEqual(['play']);
  });

  it('deduplicates recents and keeps them separate between accounts', () => {
    picker.chooseEmoji('😂'); picker.chooseEmoji('🎵'); picker.chooseEmoji('😂');
    picker.category = 'recent';
    expect(picker.filteredEmojis.map(item => item.value)).toEqual(['😂','🎵']);
    picker.username = 'Other'; picker.ngOnChanges(); expect(picker.recents).toEqual([]);
    picker.username = 'Demo'; picker.ngOnChanges(); expect(picker.recents).toEqual(['😂','🎵']);
  });

  it('ignores malformed and unknown recent entries', () => {
    localStorage.setItem('chat.emojis.Demo', 'oops'); picker.ngOnChanges(); expect(picker.recents).toEqual([]);
    localStorage.setItem('chat.emojis.Demo', JSON.stringify(['😂',null,{},'javascript:alert(1)','😂']));
    picker.ngOnChanges(); expect(picker.recents).toEqual(['😂']);
  });
});

describe('Personal sticker collection', () => {
  let library: jasmine.SpyObj<PersonalStickersService>;
  let picker: ExpressionPickerComponent;
  const custom = {id:'custom-11111111-1111-4111-8111-111111111111',label:'My sticker',src:'/api/chat/stickers/media/custom-11111111-1111-4111-8111-111111111111'};
  beforeEach(() => {
    library = jasmine.createSpyObj('library',['list','upload','remove']);
    library.list.and.resolveTo([custom]); library.upload.and.resolveTo(); library.remove.and.resolveTo();
    picker = new ExpressionPickerComponent(library); picker.username = 'Alice'; picker.ngOnChanges();
  });
  it('only loads the private collection on demand and searches labels', async () => {
    expect(library.list).not.toHaveBeenCalled();
    await picker.showShelf('mine');
    expect(picker.filteredStickers).toEqual([custom]);
    picker.query = 'unknown'; expect(picker.filteredStickers).toEqual([]);
    expect(chatSticker(custom.id)?.src).toBe(custom.src);
    expect(chatSticker('custom-../../etc/passwd')).toBeUndefined();
  });
  it('clears private collection when another user signs in', async () => {
    await picker.showShelf('mine'); library.list.and.resolveTo([]);
    picker.username = 'Bob'; picker.ngOnChanges();
    expect(picker.collection).toEqual([]);
    await Promise.resolve(); expect(picker.collection).toEqual([]);
  });
  it('ignores a late response from a closed picker', async () => {
    let resolve!: (value: typeof custom[]) => void;
    library.list.and.returnValue(new Promise(done => resolve = done));
    const loading = picker.showShelf('mine'); picker.ngOnDestroy(); resolve([custom]); await loading;
    expect(picker.collection).toEqual([]);
  });
  it('retains the collection when loading fails and exposes retry', async () => {
    library.list.and.rejectWith(new Error('offline')); await picker.showShelf('mine');
    expect(picker.error).toBe('CHAT.STICKER_LOAD_ERROR'); expect(picker.loadingCollection).toBeFalse();
    library.list.and.resolveTo([custom]); await picker.showShelf('mine');
    expect(picker.error).toBe(''); expect(picker.collection).toEqual([custom]);
  });
  it('imports sequentially and keeps successful files when another fails', async () => {
    const first = new File(['a'],'one.png'); const second = new File(['b'],'two.tgs');
    library.upload.and.callFake(async file => { if (file === second) throw new Error('unsupported'); });
    const input = {files:[first,second],value:'selected'} as unknown as HTMLInputElement;
    await picker.importFiles(input);
    expect(input.value).toBe(''); expect(library.upload.calls.count()).toBe(2);
    expect(picker.error).toBe('CHAT.STICKER_IMPORT_ERROR'); expect(picker.collection).toEqual([custom]);
    expect(picker.importing).toBeFalse();
  });
  it('rejects oversized batches without uploading', async () => {
    const input = {files:Array.from({length:31},() => new File(['a'],'one.png')),value:'x'} as unknown as HTMLInputElement;
    await picker.importFiles(input);
    expect(library.upload).not.toHaveBeenCalled(); expect(picker.error).toBe('CHAT.STICKER_BATCH_LIMIT');
  });
  it('confirms removal and preserves collection on failure', async () => {
    await picker.showShelf('mine'); picker.removeTarget = custom; library.remove.and.rejectWith(new Error('offline'));
    await picker.removeSticker(); expect(picker.collection).toEqual([custom]); expect(picker.removeTarget).toEqual(custom);
    library.remove.and.resolveTo(); await picker.removeSticker();
    expect(picker.collection).toEqual([]); expect(picker.removeTarget).toBeNull();
  });
});
