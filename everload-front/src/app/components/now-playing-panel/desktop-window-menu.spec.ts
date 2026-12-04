import { ElementRef } from '@angular/core';
import { fakeAsync, tick } from '@angular/core/testing';
import { NowPlayingPanelComponent } from './now-playing-panel.component';

describe('Desktop title-bar system menu', () => {
  let desktop: NowPlayingPanelComponent;
  let host: HTMLElement;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    desktop = Object.create(NowPlayingPanelComponent.prototype);
    Object.assign(desktop, {
      host: new ElementRef(host), musicService: { nowPlayingPanelOpen: true },
      desktopTaskbarHeight: 40, messengerConversations: [], desktopWindowZOrder: { explorer: 9500, minesweeper: 9501 },
      explorerMaximized: false, activeDesktopWindow: 'explorer', explorerWindowPosition: { x: 10, y: 20 }
    });
    spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1440);
    spyOnProperty(window, 'innerHeight', 'get').and.returnValue(900);
  });
  afterEach(() => host.remove());

  it('opens from a child of the title bar and clamps the menu inside the screen', fakeAsync(() => {
    host.innerHTML = '<section data-desktop-window="explorer"><div class="np-explorer-titlebar"><strong>Files</strong></div></section>';
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1430, clientY: 890 });
    host.addEventListener('contextmenu', event => desktop.onWindowTitleContextMenu(event));
    host.querySelector('strong')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBeTrue();
    expect(desktop.windowMenu).toEqual({ target: 'explorer', x: 1226, y: 700 });
    tick();
  }));
  it('ignores normal content and player skins', () => {
    host.innerHTML = '<section data-desktop-window="player"><div class="wa-titlebar">Player</div></section>';
    host.addEventListener('contextmenu', event => desktop.onWindowTitleContextMenu(event));
    host.querySelector('div')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(desktop.windowMenu).toBeUndefined();
  });
  it('does not maximize fixed-size games, including direct calls', () => {
    desktop.windowMenu = { target: 'minesweeper', x: 0, y: 0 };
    expect(desktop.canMaximizeWindow('minesweeper')).toBeFalse();
    desktop.runWindowMenuAction('maximize');
    expect(desktop.isWindowMaximized('minesweeper')).toBeFalse();
  });
  it('delegates maximize and restore only when the action is applicable', () => {
    const maximize = spyOn(desktop, 'toggleExplorerMaximize');
    desktop.windowMenu = { target: 'explorer', x: 0, y: 0 };
    desktop.runWindowMenuAction('restore');
    expect(maximize).not.toHaveBeenCalled();
    desktop.windowMenu = { target: 'explorer', x: 0, y: 0 };
    desktop.runWindowMenuAction('maximize');
    expect(maximize).toHaveBeenCalledTimes(1);
    desktop.explorerMaximized = true;
    desktop.windowMenu = { target: 'explorer', x: 0, y: 0 };
    desktop.runWindowMenuAction('restore');
    expect(maximize).toHaveBeenCalledTimes(2);
  });
  it('uses the existing minimize and close handlers', () => {
    const minimize = spyOn(desktop, 'minimizeWindow');
    const close = spyOn(desktop, 'closeExplorerWindow');
    desktop.windowMenu = { target: 'explorer', x: 0, y: 0 };
    desktop.runWindowMenuAction('minimize');
    expect(minimize).toHaveBeenCalledWith('explorer');
    desktop.windowMenu = { target: 'explorer', x: 0, y: 0 };
    desktop.runWindowMenuAction('close');
    expect(close).toHaveBeenCalled();
    expect(desktop.windowMenu).toBeNull();
  });
  it('supports independent Messenger conversations', () => {
    const conversation = { target: 'conversation-9', maximized: true } as any;
    desktop.messengerConversations = [conversation];
    const restore = spyOn(desktop, 'toggleConversationMaximize');
    desktop.windowMenu = { target: 'conversation-9', x: 0, y: 0 };
    desktop.runWindowMenuAction('restore');
    expect(restore).toHaveBeenCalledWith(conversation);
  });
  it('navigates enabled items with arrows and closes with Escape', () => {
    host.innerHTML = '<div class="np-window-system-menu"><button disabled>Restore</button><button>Minimize</button><button>Close</button></div>';
    const buttons = host.querySelectorAll('button');
    buttons[1].focus();
    desktop.windowMenu = { target: 'explorer', x: 0, y: 0 };
    desktop.onWindowMenuKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(buttons[2]);
    desktop.onWindowMenuKeydown(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(document.activeElement).toBe(buttons[1]);
    desktop.onWindowMenuKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(desktop.windowMenu).toBeNull();
  });
  it('does not start dragging a window when right-clicking its title', () => {
    const focus = spyOn(desktop, 'focusWindow');
    desktop.beginWindowDrag(new MouseEvent('mousedown', { button: 2 }), 'explorer');
    expect(focus).not.toHaveBeenCalled();
  });
});
