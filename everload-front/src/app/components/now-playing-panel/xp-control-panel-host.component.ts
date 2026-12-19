import { AfterViewInit, Component, ComponentRef, EventEmitter, Input, OnChanges, OnDestroy, Output, ViewChild, ViewContainerRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import type { XpControlPanelComponent } from './xp-control-panel.component';
import type { XpDesktopSettings } from './xp-desktop-settings';

@Component({selector:'app-xp-control-panel-host',standalone:true,imports:[CommonModule,TranslateModule],
  template:`<ng-container #outlet></ng-container><button *ngIf="failed" type="button" class="xp-settings-retry" (click)="load()">{{ 'CHAT.RETRY' | translate }}</button>`,
  styles:[`.xp-settings-retry{position:fixed;left:45%;top:40%;z-index:20000;padding:12px}`]})
export class XpControlPanelHostComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() value!: XpDesktopSettings;
  @Input() error = false;
  @Output() preview = new EventEmitter<XpDesktopSettings>();
  @Output() applied = new EventEmitter<{value:XpDesktopSettings; close:boolean}>();
  @Output() cancelled = new EventEmitter<void>();
  @ViewChild('outlet',{read:ViewContainerRef,static:true}) outlet!: ViewContainerRef;
  failed = false;
  private panel?: ComponentRef<XpControlPanelComponent>;
  private destroyed = false;
  private pending = false;
  private subscriptions = new Subscription();
  ngAfterViewInit(): void { void this.load(); }
  ngOnChanges(): void { this.panel?.setInput('value',this.value); this.panel?.setInput('error',this.error); }
  ngOnDestroy(): void { this.destroyed = true; this.subscriptions.unsubscribe(); }
  async load(): Promise<void> {
    if (this.pending || this.panel || this.destroyed) return;
    this.pending = true; this.failed = false;
    try {
      const {XpControlPanelComponent} = await import('./xp-control-panel.component');
      if (this.destroyed) return;
      this.panel = this.outlet.createComponent(XpControlPanelComponent); this.ngOnChanges();
      this.subscriptions.add(this.panel.instance.preview.subscribe(value => this.preview.emit(value)));
      this.subscriptions.add(this.panel.instance.applied.subscribe(value => this.applied.emit(value)));
      this.subscriptions.add(this.panel.instance.cancelled.subscribe(() => this.cancelled.emit()));
    } catch { this.failed = true; }
    finally { this.pending = false; }
  }
}
