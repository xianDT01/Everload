import { isQuiet, NoticePreferences, playNoticeSound, readNotices, saveNotices, wantsNotice } from './notice-preferences';

describe('Notice preferences', () => {
  const usual: NoticePreferences = { chat: true, rooms: true, sound: false, quiet: false, from: '23:00', until: '08:00' };
  const at = (time: string) => new Date(`2026-01-01T${time}:00`);
  beforeEach(() => localStorage.removeItem('everload_notices'));
  afterEach(() => localStorage.removeItem('everload_notices'));

  it('tells about everything, without sound, until the person says otherwise', () => {
    expect(readNotices()).toEqual(usual);
    expect([wantsNotice('chat'), wantsNotice('rooms'), wantsNotice('sound')]).toEqual([true, true, false]);
    saveNotices({ ...usual, rooms: false, sound: true });
    expect([wantsNotice('chat'), wantsNotice('rooms'), wantsNotice('sound')]).toEqual([true, false, true]);
  });

  it('survives what it cannot read', () => {
    localStorage.setItem('everload_notices', '{');
    expect(readNotices()).toEqual(usual);
    localStorage.setItem('everload_notices', '{"chat":false,"from":"99:99","until":""}');
    expect(readNotices()).toEqual({ ...usual, chat: false });
  });

  it('keeps quiet in the chosen hours, also over midnight', () => {
    const night = { ...usual, quiet: true }, nap = { ...night, from: '15:00', until: '16:30' };
    expect(['22:59', '23:00', '03:00', '07:59', '08:00'].map(time => isQuiet(night, at(time)))).toEqual([false, true, true, true, false]);
    expect(['14:59', '15:00', '16:30'].map(time => isQuiet(nap, at(time)))).toEqual([false, true, false]);
    expect(isQuiet(usual, at('03:00'))).toBeFalse();
    expect(isQuiet({ ...night, from: '08:00' }, at('08:00'))).toBeFalse();
    jasmine.clock().install().mockDate(at('02:00'));
    saveNotices(night);
    expect(wantsNotice('chat')).toBeFalse();
    jasmine.clock().uninstall();
  });

  it('sounds without failing', () => expect(() => playNoticeSound()).not.toThrow());
});
