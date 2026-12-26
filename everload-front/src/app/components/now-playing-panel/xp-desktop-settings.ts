export interface XpDesktopSettings {
  sounds: boolean; sessionSounds: boolean; messages: boolean; online: boolean; buzz: boolean;
  balloons: boolean; screensaver: boolean; minutes: number; wallpaper: string; customWallpaper: string;
  skin: 'wmp' | 'winamp' | 'winamp-legacy' | 'macos' | 'foobar';
  iconScale: number; labelSize: number; hiddenIcons: string[];
  positions: Record<string, {x:number; y:number}>;
}

export const XP_SETTINGS_DEFAULTS = {
  sounds:true, sessionSounds:true, messages:true, online:true, buzz:true,
  balloons:true, screensaver:true, minutes:1.5, wallpaper:'xp', customWallpaper:'', skin:'wmp',
  iconScale:0.8, labelSize:11, hiddenIcons:[], positions:{}
} as XpDesktopSettings;

export function readXpValue(user: string, key: string): string | null {
  try {
    if (user) {
      const values = JSON.parse(localStorage.getItem('everload.windows.account.' + encodeURIComponent(user)) || '{}');
      if (typeof values?.[key] === 'string') return values[key];
    }
    return localStorage.getItem(key);
  } catch { return null; }
}

export function writeXpValues(user: string, updates: Record<string,string>): boolean {
  try {
    if (!user) { for (const [key,value] of Object.entries(updates)) localStorage.setItem(key,value); }
    else {
      const key = 'everload.windows.account.' + encodeURIComponent(user);
      let previous: unknown;
      try { previous = JSON.parse(localStorage.getItem(key) || '{}'); } catch { previous = {}; }
      const values = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
      localStorage.setItem(key,JSON.stringify({...values,...updates}));
    }
    return true;
  } catch { return false; }
}

export function normalizeXpSettings(value: Partial<XpDesktopSettings>): XpDesktopSettings {
  value = value && typeof value === 'object' ? value : {};
  const result = {...XP_SETTINGS_DEFAULTS,...value};
  for (const key of ['sounds','sessionSounds','messages','online','buzz','balloons','screensaver'] as const) {
    result[key] = typeof value[key] === 'boolean' ? value[key]! : true;
  }
  result.minutes = [1,1.5,2,5,10,15,30].includes(Number(value.minutes)) ? Number(value.minutes) : 1.5;
  result.iconScale = [0.65,0.8,1].includes(Number(value.iconScale)) ? Number(value.iconScale) : 0.8;
  result.labelSize = [10,11,13].includes(Number(value.labelSize)) ? Number(value.labelSize) : 11;
  result.skin = ['wmp','winamp','winamp-legacy','macos','foobar'].includes(value.skin || '') ? value.skin! : 'wmp';
  result.customWallpaper = typeof value.customWallpaper === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value.customWallpaper) && value.customWallpaper.length <= 2800000 ? value.customWallpaper : '';
  result.wallpaper = ['xp','midnight','sunset','forest'].includes(value.wallpaper || '') || value.wallpaper === 'custom' && !!result.customWallpaper ? value.wallpaper! : 'xp';
  result.hiddenIcons = Array.isArray(value.hiddenIcons) ? [...new Set(value.hiddenIcons.filter(id => typeof id === 'string' && id !== 'settings'))] : [];
  result.positions = {};
  for (const id of ['explorer','music','manager','player','calculator','notepad','equalizer','snake','xp','messenger','youtube','browser','minesweeper','wallpaper','settings','paint','recycle','rooms','bpm']) {
    const position = value.positions?.[id];
    if (Number.isFinite(position?.x) && Number.isFinite(position?.y)) result.positions[id] = {x:position!.x,y:position!.y};
  }
  return result;
}
