/** Plays a piece of each song behind the story, blending one into the next. It never touches the queue or the history. */
export class RecapAudio {
  private current: { key: string; audio: HTMLAudioElement } | null = null;
  private readonly fades = new Map<HTMLAudioElement, ReturnType<typeof setInterval>>();
  private paused = false;
  muted = false;

  constructor(private readonly volume: number, private readonly create: () => HTMLAudioElement = () => new Audio()) {}

  play(key: string, url: string): void {
    if (this.current?.key === key) return;
    if (this.current) this.fade(this.current.audio, 0);
    const audio = this.create();
    this.current = { key, audio };
    audio.volume = 0; audio.muted = this.muted; audio.preload = 'auto';
    // The chorus is more likely to be here than at the beginning.
    audio.addEventListener('loadedmetadata', () => { if (Number.isFinite(audio.duration) && audio.duration > 60) audio.currentTime = audio.duration * .35; }, { once: true });
    audio.addEventListener('ended', () => { audio.currentTime = 0; this.start(audio); });
    audio.src = url;
    if (!this.paused) this.start(audio);
    this.fade(audio, this.volume);
  }

  pause(paused: boolean): void {
    this.paused = paused;
    if (paused) this.current?.audio.pause(); else if (this.current) this.start(this.current.audio);
  }

  mute(muted: boolean): void { this.muted = muted; if (this.current) this.current.audio.muted = muted; }

  stop(): void {
    this.fades.forEach((timer, audio) => { clearInterval(timer); this.release(audio); });
    this.fades.clear();
    if (this.current) this.release(this.current.audio);
    this.current = null;
  }

  /** A song that cannot be played leaves the scene silent, nothing else. */
  private start(audio: HTMLAudioElement): void { audio.play()?.catch(() => undefined); }

  private fade(audio: HTMLAudioElement, to: number): void {
    clearInterval(this.fades.get(audio));
    const step = (to - audio.volume) / 16;
    let left = 16;
    this.fades.set(audio, setInterval(() => {
      audio.volume = Math.max(0, Math.min(1, audio.volume + step));
      if (--left) return;
      clearInterval(this.fades.get(audio)); this.fades.delete(audio);
      if (to === 0) this.release(audio);
    }, 50));
  }

  private release(audio: HTMLAudioElement): void { audio.pause(); audio.removeAttribute('src'); audio.load(); }
}
