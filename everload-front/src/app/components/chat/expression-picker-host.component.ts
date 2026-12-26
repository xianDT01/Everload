import { AfterViewInit, Component, ComponentRef, EventEmitter, Input, OnChanges, OnDestroy, Output, ViewChild, ViewContainerRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import type { ExpressionPickerComponent } from './expression-picker.component';
import { ChatSticker } from './chat-expression-catalog';

@Component({
  selector:'app-expression-picker-host', standalone:true,
  imports:[CommonModule, MatIconModule, TranslateModule],
  template:`
    <ng-container #outlet></ng-container>
    <p *ngIf="loading" role="status">{{ 'LOADING' | translate }}</p>
    <div *ngIf="failed"><p role="alert">{{ 'CHAT.EXPRESSION_LOAD_ERROR' | translate }}</p>
      <button type="button" (click)="load()" [title]="'CHAT.RETRY' | translate" [attr.aria-label]="'CHAT.RETRY' | translate"><mat-icon>refresh</mat-icon></button></div>
  `,
  styles:[`:host { display:block; min-width:0; } p { margin:0; padding:16px; font-size:13px; } div { display:flex; align-items:center; } button { width:32px; height:32px; display:grid; place-items:center; border:0; border-radius:4px; background:transparent; color:inherit; cursor:pointer; }`]
})
export class ExpressionPickerHostComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() username = '';
  @Input() busy = false;
  @Output() emojiSelected = new EventEmitter<string>();
  @Output() stickerSelected = new EventEmitter<ChatSticker>();
  @Output() closed = new EventEmitter<void>();
  @ViewChild('outlet', {read:ViewContainerRef, static:true}) outlet!: ViewContainerRef;
  loading = true;
  failed = false;
  private picker?: ComponentRef<ExpressionPickerComponent>;
  private pending?: Promise<void>;
  private destroyed = false;
  private readonly subscriptions = new Subscription();

  ngAfterViewInit(): void { void this.load(); }
  ngOnChanges(): void {
    this.picker?.setInput('username', this.username);
    this.picker?.setInput('busy', this.busy);
  }
  ngOnDestroy(): void { this.destroyed = true; this.subscriptions.unsubscribe(); }

  load(): Promise<void> {
    this.pending ??= this.loadPicker().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async loadPicker(): Promise<void> {
    if (this.picker || this.destroyed) return;
    this.loading = true;
    this.failed = false;
    try {
      const {ExpressionPickerComponent} = await import('./expression-picker.component');
      if (this.destroyed) return;
      this.picker = this.outlet.createComponent(ExpressionPickerComponent);
      this.ngOnChanges();
      this.subscriptions.add(this.picker.instance.emojiSelected.subscribe(value => this.emojiSelected.emit(value)));
      this.subscriptions.add(this.picker.instance.stickerSelected.subscribe(value => this.stickerSelected.emit(value)));
      this.subscriptions.add(this.picker.instance.closed.subscribe(() => this.closed.emit()));
    } catch { this.failed = true; }
    finally { this.loading = false; }
  }
}
