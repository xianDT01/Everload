import { ExpressionPickerComponent } from './expression-picker.component';
import { CHAT_STICKERS, chatSticker } from './chat-expression-catalog';
import { CHAT_EMOJIS } from './chat-emoji-catalog';

describe('Chat expressions', () => {
  let picker: ExpressionPickerComponent;
  beforeEach(() => { localStorage.clear(); picker = new ExpressionPickerComponent(); picker.username = 'Demo'; picker.ngOnChanges(); });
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
