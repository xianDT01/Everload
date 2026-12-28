/** Copies text also over plain http on a local network, where the clipboard API does not exist. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* Falls back to the old method. */ }
  const area = document.createElement('textarea'), focused = document.activeElement as HTMLElement | null;
  area.value = text; area.setAttribute('readonly', ''); area.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(area); area.select();
  try { return document.execCommand('copy'); }
  catch { return false; }
  finally { area.remove(); focused?.focus(); }
}
