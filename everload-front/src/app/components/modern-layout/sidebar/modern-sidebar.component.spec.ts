import { ModernSidebarComponent } from './modern-sidebar.component';

describe('ModernSidebarComponent collapsing', () => {
  function create(collapsed: boolean) {
    const sidebar = new ModernSidebarComponent({} as any, {} as any, {} as any);
    sidebar.collapsed = collapsed;
    sidebar.collapsedChange.subscribe(value => sidebar.collapsed = value);
    return sidebar;
  }

  it('collapses closing the theme list, and expands again', () => {
    const sidebar = create(false);
    sidebar.toggleThemes();
    expect(sidebar.showThemes).toBeTrue();
    sidebar.toggleCollapsed();
    expect([sidebar.collapsed, sidebar.showThemes]).toEqual([true, false]);
    sidebar.toggleCollapsed();
    expect(sidebar.collapsed).toBeFalse();
  });

  it('expands to show the themes', () => {
    const sidebar = create(true);
    sidebar.toggleThemes();
    expect([sidebar.collapsed, sidebar.showThemes]).toEqual([false, true]);
  });
});
