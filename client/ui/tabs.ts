// Tabs (WAI-ARIA tabs pattern, automatic activation): one tab stop, arrow keys, Home and End
// switch tabs. Markup: [role=tablist] > [role=tab][data-tab][aria-controls], and the panels
// with role=tabpanel and the matching ids.
import { moveFor, moveIndex } from './keys.ts';

export function bindTabs(list: HTMLElement, onChange: (tab: string) => void): void {
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  const select = (index: number): void => {
    const chosen = tabs[index];
    if (!chosen) return;
    tabs.forEach((tab) => {
      const on = tab === chosen;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
      if (panel) panel.hidden = !on;
    });
    chosen.focus();
    onChange(chosen.dataset.tab ?? '');
  };
  tabs.forEach((tab, i) => tab.addEventListener('click', () => select(i)));
  list.addEventListener('keydown', (e) => {
    const move = moveFor(e.key, 'both');
    if (!move) return;
    e.preventDefault();
    select(moveIndex(tabs.findIndex((tab) => tab === document.activeElement), move, tabs.length, true));
  });
}
