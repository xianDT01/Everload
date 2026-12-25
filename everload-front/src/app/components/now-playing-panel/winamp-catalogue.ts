/** The public catalogue of classic skins (skins.webamp.org). Nothing is bundled: each skin is downloaded when chosen. */
export interface CatalogueSkin { id: string; name: string; picture: string; file: string; }
export interface CataloguePage { skins: CatalogueSkin[]; total: number | null; more: boolean; }

export const CATALOGUE_PAGE = 30;
const API = 'https://api.webamp.org/graphql';
const FILES = 'https://r2.webampskins.org/';
const MAX_FILE = 10485760;
const FIELDS = 'md5 filename nsfw';

interface Node { md5?: unknown; filename?: unknown; nsfw?: unknown; }

/** Plain fetch on purpose: the session token of EverLoad must never travel to another site. */
const outside = (url: string, options: RequestInit = {}) => fetch(url, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer' });

async function ask(query: string, variables: Record<string, unknown>, signal?: AbortSignal): Promise<any> {
  const response = await outside(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }), signal });
  const data = response.ok ? (await response.json())?.data : null;
  if (!data) throw new Error('SKIN_CATALOGUE');
  return data;
}

/** Addresses are built here from the identifier, so an answer can never point the browser elsewhere. */
function clean(nodes: unknown): CatalogueSkin[] {
  return (Array.isArray(nodes) ? nodes as (Node | null)[] : [])
    .filter((node): node is Node => !!node && node.nsfw === false && /^[0-9a-f]{32}$/.test(String(node.md5)))
    .map(({ md5, filename }) => ({
      id: String(md5),
      name: String(filename || 'Winamp').replace(/\.(wsz|zip)$/i, '').replace(/[_\s]+/g, ' ').trim().slice(0, 60) || 'Winamp',
      picture: `${FILES}screenshots/${md5}.png`, file: `${FILES}skins/${md5}.wsz`
    }));
}

export async function browseCatalogue(search: string, offset: number, signal?: AbortSignal): Promise<CataloguePage> {
  const page = { first: CATALOGUE_PAGE, offset };
  if (search) {
    const { search_classic_skins: nodes } = await ask(`query($q:String!,$first:Int!,$offset:Int!){search_classic_skins(query:$q,first:$first,offset:$offset){${FIELDS}}}`, { q: search, ...page }, signal);
    return { skins: clean(nodes), total: null, more: nodes?.length === CATALOGUE_PAGE };
  }
  const { skins } = await ask(`query($first:Int!,$offset:Int!){skins(first:$first,offset:$offset,sort:MUSEUM){count nodes{${FIELDS}}}}`, page, signal);
  return { skins: clean(skins?.nodes), total: Number(skins?.count) || null, more: skins?.nodes?.length === CATALOGUE_PAGE };
}

export async function downloadSkin(skin: CatalogueSkin): Promise<File> {
  const response = await outside(skin.file);
  if (!response.ok) throw new Error('SKIN_CATALOGUE');
  if (Number(response.headers.get('Content-Length')) > MAX_FILE) throw new Error('SKIN_SIZE');
  return new File([await response.blob()], skin.name + '.wsz');
}
