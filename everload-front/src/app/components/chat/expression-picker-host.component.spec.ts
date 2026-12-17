import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { ExpressionPickerHostComponent } from './expression-picker-host.component';
import { ExpressionPickerComponent } from './expression-picker.component';
import { CHAT_STICKERS } from './chat-expression-catalog';
import { HttpClientTestingModule } from '@angular/common/http/testing';

describe('Lazy expression picker', () => {
  it('loads the selector on demand and forwards its inputs and selections', async () => {
    await TestBed.configureTestingModule({
      imports:[ExpressionPickerHostComponent,HttpClientTestingModule,TranslateModule.forRoot()]
    }).compileComponents();
    const fixture=TestBed.createComponent(ExpressionPickerHostComponent);
    fixture.componentRef.setInput('username','LazyDemo');
    fixture.componentRef.setInput('busy',true);
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(ExpressionPickerComponent))).toBeNull();
    await fixture.componentInstance.load();
    fixture.detectChanges();
    const child=fixture.debugElement.query(By.directive(ExpressionPickerComponent)).componentInstance as ExpressionPickerComponent;
    expect(child.username).toBe('LazyDemo'); expect(child.busy).toBeTrue();
    const selected=jasmine.createSpy(); fixture.componentInstance.stickerSelected.subscribe(selected);
    child.stickerSelected.emit(CHAT_STICKERS[0]); expect(selected).toHaveBeenCalledWith(CHAT_STICKERS[0]);
  });
});
