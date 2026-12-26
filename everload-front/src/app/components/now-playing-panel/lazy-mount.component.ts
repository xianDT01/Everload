import { Component, ComponentRef, Input, OnChanges, OnDestroy, SimpleChanges, Type, ViewChild, ViewContainerRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';

/** Shows a component that is only downloaded when needed, with its inputs and outputs. */
@Component({selector: 'app-lazy-mount', standalone: true, imports: [CommonModule, TranslateModule],
  template: `<ng-container #outlet></ng-container><button *ngIf="failed" type="button" (click)="mount()">{{ 'CHAT.RETRY' | translate }}</button>`,
  styles: [`:host{display:contents}`]})
export class LazyMountComponent implements OnChanges, OnDestroy {
  @Input({required: true}) load!: () => Promise<Type<any>>;
  @Input() inputs: Record<string, unknown> = {};
  @Input() outputs: Record<string, (value: any) => void> = {};
  @ViewChild('outlet', {read: ViewContainerRef, static: true}) outlet!: ViewContainerRef;
  failed = false;
  private view?: ComponentRef<any>;
  private gone = false;
  private readonly listening = new Subscription();

  ngOnChanges({inputs}: SimpleChanges): void {
    if (!this.view) {
      if (!inputs || inputs.firstChange) void this.mount();
      return;
    }
    for (const [name, value] of Object.entries(this.inputs)) if (value !== inputs?.previousValue[name]) this.view.setInput(name, value);
  }
  ngOnDestroy(): void { this.gone = true; this.listening.unsubscribe(); }

  async mount(): Promise<void> {
    this.failed = false;
    try {
      const type = await this.load();
      if (this.gone || this.view) return;
      this.view = this.outlet.createComponent(type);
      for (const [name, listener] of Object.entries(this.outputs)) this.listening.add(this.view.instance[name].subscribe(listener));
      for (const [name, value] of Object.entries(this.inputs)) this.view.setInput(name, value);
    } catch { this.failed = !this.gone; }
  }
}
