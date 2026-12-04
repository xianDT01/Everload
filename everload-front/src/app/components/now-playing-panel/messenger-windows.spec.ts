import { NowPlayingPanelComponent } from './now-playing-panel.component';

describe('Independent Messenger desktop windows', () => {
  let desktop: NowPlayingPanelComponent;
  beforeEach(() => {
    desktop = Object.create(NowPlayingPanelComponent.prototype);
    Object.assign(desktop, {
      messengerConversations: [], desktopTaskbarHeight: 40, desktopHiddenWindows: [],
      desktopWindowZOrder: { player: 9502, messenger: 9501 },
      playerMinimized: true, messengerOpen: true, messengerMinimized: false,
      activeDesktopWindow: 'messenger', messengerWindowPosition: { x: 100, y: 80 },
      messengerWindowSize: { width: 340, height: 500 }, messengerAppearance: { accent: '#245db5', background: '#f4f8ff' }
    });
    spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1440);
    spyOnProperty(window, 'innerHeight', 'get').and.returnValue(900);
  });
  it('opens separate windows but reuses an already open conversation', () => {
    desktop.openMessengerConversation({ id: 1, name: 'Ada', type: 'PRIVATE' } as any);
    desktop.openMessengerConversation({ id: 2, name: 'Music', type: 'GROUP' } as any);
    desktop.openMessengerConversation({ id: 1, name: 'Ada', type: 'PRIVATE' } as any);
    expect(desktop.messengerConversations.length).toBe(2);
    expect(desktop.activeDesktopWindow).toBe('conversation-1');
  });
  it('minimizes and restores the same window and restores its size after maximizing', () => {
    desktop.openMessengerConversation({ id: 1, name: 'Ada' } as any);
    const conversation = desktop.messengerConversations[0];
    const original = { ...conversation.size };
    desktop.toggleConversationTask(conversation);
    expect(conversation.minimized).toBeTrue();
    desktop.toggleConversationTask(conversation);
    expect(conversation.minimized).toBeFalse();
    desktop.toggleConversationMaximize(conversation);
    expect(conversation.size.height).toBe(860);
    desktop.toggleConversationMaximize(conversation);
    expect(conversation.size).toEqual(original);
  });
  it('shows the desktop and restores only the windows that were visible', () => {
    desktop.openMessengerConversation({ id: 1, name: 'Ada' } as any);
    desktop.openMessengerConversation({ id: 2, name: 'Lin' } as any);
    desktop.messengerConversations[1].minimized = true;
    desktop.showDesktop();
    expect(desktop.messengerMinimized).toBeTrue();
    expect(desktop.messengerConversations[0].minimized).toBeTrue();
    desktop.showDesktop();
    expect(desktop.messengerMinimized).toBeFalse();
    expect(desktop.messengerConversations[0].minimized).toBeFalse();
    expect(desktop.messengerConversations[1].minimized).toBeTrue();
  });
  it('closes one chat without closing another and removes its focus entry', () => {
    desktop.openMessengerConversation({ id: 1, name: 'Ada' } as any);
    desktop.openMessengerConversation({ id: 2, name: 'Lin' } as any);
    desktop.closeMessengerConversation(desktop.messengerConversations[1]);
    expect(desktop.messengerConversations.map(item => item.group.id)).toEqual([1]);
    expect((desktop as any).desktopWindowZOrder['conversation-2']).toBeUndefined();
  });
  it('tiles conversations inside the available workspace', () => {
    desktop.messengerMinimized = true;
    desktop.openMessengerConversation({ id: 1 } as any);
    desktop.openMessengerConversation({ id: 2 } as any);
    desktop.arrangeDesktopWindows('tile');
    for (const conversation of desktop.messengerConversations) {
      expect(conversation.position.x + conversation.size.width).toBeLessThanOrEqual(1440);
      expect(conversation.position.y + conversation.size.height).toBeLessThanOrEqual(860);
    }
    expect(desktop.messengerConversations[0].position.x).not.toBe(desktop.messengerConversations[1].position.x);
  });
});
