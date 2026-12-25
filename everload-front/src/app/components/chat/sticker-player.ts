/** Plays sticker sounds one at a time; pressing the same one again stops it. */
class StickerPlayer {
  playing: unknown = null;
  private audio?: HTMLAudioElement;

  toggle(key: unknown, url: string): void {
    const same = this.playing === key;
    this.stop();
    if (same) return;
    const audio = this.audio = new Audio(url);
    const finish = () => { if (this.audio === audio) this.stop(); };
    audio.addEventListener('ended', finish);
    audio.addEventListener('error', finish);
    this.playing = key;
    audio.play().catch(finish);
  }

  stop(): void {
    this.audio?.pause();
    this.audio = undefined;
    this.playing = null;
  }
}
export const stickerPlayer = new StickerPlayer();
