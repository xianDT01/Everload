import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import type { Notice } from '../modern-layout/notices/modern-notices.service';
import type { ActiveUser } from '../../services/chat.service';

/** A `notice` comes and goes with the notice it shows, which keeps its own time. */
export interface XpBalloon { kind: 'song' | 'online' | 'message' | 'notice'; title: string; body: string; groupId?: number; username?: string; notice?: Notice; }
export type XpBalloonAction = 'open' | 'next' | 'hold' | 'release';

const same = (a: XpBalloon, b: XpBalloon) => a.kind === b.kind && a.groupId === b.groupId && a.username === b.username;

/** One balloon at a time, like XP. A newer one about the same thing takes its place instead of queueing. */
export class XpBalloonQueue {
  current: XpBalloon | null = null;
  private waiting: XpBalloon[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly life = 7000) {}

  push(balloon: XpBalloon): void {
    if (!this.current || same(this.current, balloon)) { this.current = balloon; this.resume(); }
    else if (balloon.kind === 'notice') { this.waiting = [this.current, ...this.waiting].slice(0, 4); this.current = balloon; this.resume(); }
    else this.waiting = [...this.waiting.filter(item => !same(item, balloon)), balloon].slice(-4);
  }
  next(): void {
    this.hold();
    this.current = this.waiting.shift() ?? null;
    if (this.current) this.resume();
  }
  drop(kind: XpBalloon['kind']): void {
    this.waiting = this.waiting.filter(item => item.kind !== kind);
    if (this.current?.kind === kind) this.next();
  }
  /** The balloon stays while the pointer is on it. */
  hold(): void { clearTimeout(this.timer); }
  resume(): void { this.hold(); if (this.current?.kind !== 'notice') this.timer = setTimeout(() => this.next(), this.life); }
  clear(): void { this.hold(); this.waiting = []; this.current = null; }
}

/** Who has just connected. The first look only takes note: nobody wants ten notices on opening. */
export class PresenceWatch {
  private known: Set<string> | null = null;
  private at = 0;
  arrivals(users: ActiveUser[], me: string, now = Date.now()): string[] {
    const online = users.filter(user => user.online && user.username !== me).map(user => user.username);
    // After a long pause everything looks new, so start over.
    const known = this.known && now - this.at < 120000 ? this.known : null;
    this.known = new Set(online); this.at = now;
    return known ? online.filter(name => !known.has(name)) : [];
  }
  reset(): void { this.known = null; }
}

@Component({
  selector: 'app-xp-balloon', standalone: true, imports: [CommonModule, TranslateModule],
  template: `
    <section *ngIf="queue.current as item" class="balloon" role="status" (mouseenter)="hover(true, item)" (mouseleave)="hover(false, item)">
      <header><i [class]="item.notice?.kind ?? item.kind" aria-hidden="true">{{ item.notice?.kind === 'error' ? '!' : item.kind === 'song' || item.notice ? '♪' : 'i' }}</i>
        <strong>{{ item.title }}</strong>
        <button type="button" class="close" (click)="item.notice ? act('open', item) : queue.next()" [title]="'COMMON.CLOSE' | translate" [attr.aria-label]="'COMMON.CLOSE' | translate">×</button></header>
      <button type="button" class="body" (click)="act('open', item)">{{ item.body }}</button>
      <button type="button" class="link" *ngIf="!item.notice || item.notice.undo || item.notice.retry" (click)="act(item.kind === 'song' || item.notice ? 'next' : 'open', item)">{{
        (item.notice ? (item.notice.retry ? 'NOTICE.RETRY' : 'PLAYLISTS.UNDO') : 'WINDOWS.BALLOON_' + item.kind) | translate }}</button>
    </section>`,
  styles: [`
    .balloon{position:relative;width:min(300px,80vw);box-sizing:border-box;padding:7px 9px 8px;background:#ffffe1;color:#000;border:1px solid #000;border-radius:8px;box-shadow:2px 2px 3px #0006;font:11px/1.35 Tahoma,Verdana,sans-serif;animation:in .18s ease-out}
    .balloon:before,.balloon:after{content:'';position:absolute;right:26px;top:100%;border:solid transparent;border-width:18px 0 0 16px;border-top-color:#000}
    .balloon:after{right:27px;margin-top:-2px;border-top-color:#ffffe1}
    header{display:flex;align-items:center;gap:6px}
    header strong{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    i{display:grid;place-items:center;width:15px;height:15px;flex:none;border-radius:50%;background:#2b63c9;color:#fff;font:bold 11px/1 Georgia,serif}
    i.online{background:#3b9b2f}i.message{background:#e0862a}i.error{background:#d4351c}
    button{padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
    .close{width:15px;height:15px;flex:none;border:1px solid #b9b89c;border-radius:3px;text-align:center;line-height:12px}
    .close:hover{background:#e2502f;border-color:#a5341c;color:#fff}
    .body{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;width:100%;margin:4px 0 5px;overflow-wrap:anywhere}
    .link{color:#003399;text-decoration:underline}
    button:focus-visible{outline:1px dotted #000;outline-offset:1px}
    @keyframes in{from{opacity:0;transform:translateY(6px)}}
    @media (prefers-reduced-motion:reduce){.balloon{animation:none}}`]
})
export class XpBalloonComponent {
  @Input({required: true}) queue!: XpBalloonQueue;
  @Output() action = new EventEmitter<{action: XpBalloonAction; item: XpBalloon}>();
  act(action: 'open' | 'next', item: XpBalloon): void {
    this.action.emit({action, item});
    // Skipping a song brings its own balloon; the rest have done their job.
    if (action === 'open' && !item.notice) this.queue.next();
  }
  hover(on: boolean, item: XpBalloon): void {
    if (item.notice) this.action.emit({action: on ? 'hold' : 'release', item});
    else if (on) this.queue.hold(); else this.queue.resume();
  }
}
