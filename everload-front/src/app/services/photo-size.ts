/** Asks the server for an artist's photo at about the size it is seen, instead of 1000 × 1000 for a small circle. */
export function sizedPhoto(url: string | null | undefined, width = 320): string {
  if (!url) return '';
  if (!/\/api\/(music\/(artist-auto-image|album-auto-cover)|artists\/image)\//.test(url) || /[?&]w=/.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}w=${width}`;
}
