// An editable combobox with suggestions (WAI-ARIA APG, list autocomplete with manual
// selection): any text is allowed, the list only helps.
//   typing filters the list; Down and Up open it and move; Enter takes the active suggestion;
//   Escape closes it; the button at the end shows every suggestion
import { esc, within } from '../dom.ts';
import { icon } from '../icons.ts';
import { ListPopup } from './popup.ts';
import { filterSuggestions, moveFor, moveIndex } from './keys.ts';

export interface ComboboxConfig {
  labelledBy: string;   // id of the input's visible label
  title: string;        // that label's text (names the button that shows every suggestion)
  onPick: (value: string) => void;
}

export class Combobox {
  private readonly input: HTMLInputElement;
  private readonly cfg: ComboboxConfig;
  private readonly popup: ListPopup;
  private suggestions: string[] = [];

  // `input` sits alone in its wrapper; the button and the list are added next to it.
  constructor(input: HTMLInputElement, cfg: ComboboxConfig) {
    this.input = input;
    this.cfg = cfg;
    const host = input.parentElement;
    if (!host) throw new Error('combobox input without a wrapper');
    host.classList.add('ui-combo');
    const listId = `${input.id}-list`;
    Object.entries({
      role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId, autocomplete: 'off',
    }).forEach(([k, v]) => input.setAttribute(k, v));
    input.classList.add('ui-field');
    host.insertAdjacentHTML('beforeend', `<button type="button" class="ui-combo__toggle" tabindex="-1" aria-label="${esc(cfg.title)}"
      aria-controls="${esc(listId)}" aria-expanded="false">${icon('chevron', 'icon ui-chevron')}</button>`);
    const toggle = within<HTMLButtonElement>(host, '.ui-combo__toggle');
    this.popup = new ListPopup(host, {
      id: listId, labelledBy: cfg.labelledBy, title: cfg.title, sheet: false,
      onPick: (index) => this.take(index),
      onDismiss: () => this.close(),
    });
    toggle.addEventListener('pointerdown', (e) => e.preventDefault());
    toggle.addEventListener('click', () => {
      if (this.popup.isOpen) this.close();
      else this.open('');
      input.focus();
    });
    input.addEventListener('input', () => this.open(input.value, false));
    input.addEventListener('keydown', (e) => this.onKey(e));
    input.addEventListener('blur', () => this.close());
  }

  setSuggestions(list: string[]): void {
    this.suggestions = list;
    if (this.popup.isOpen) this.open(this.input.value, false);
  }

  // Opened from the keyboard or the button, a value that already is a suggestion shows them all.
  private open(typed: string, all = true): void {
    const query = all && this.suggestions.includes(typed) ? '' : typed;
    const shown = filterSuggestions(this.suggestions, query);
    if (!shown.length || (shown.length === 1 && shown[0] === typed && !all)) {
      this.close();
      return;
    }
    this.popup.setOptions(shown.map((s) => ({ value: s, label: s })), this.input.value);
    this.popup.open(this.input);
    this.setExpanded(true);
    this.input.removeAttribute('aria-activedescendant');
  }

  private close(): void {
    if (!this.popup.isOpen) return;
    this.popup.close();
    this.setExpanded(false);
    this.input.removeAttribute('aria-activedescendant');
  }

  private setExpanded(open: boolean): void {
    this.input.setAttribute('aria-expanded', String(open));
    this.input.parentElement?.querySelector('.ui-combo__toggle')?.setAttribute('aria-expanded', String(open));
  }

  private activate(index: number): void {
    const id = this.popup.setActive(index);
    if (id) this.input.setAttribute('aria-activedescendant', id);
    else this.input.removeAttribute('aria-activedescendant');
  }

  private take(index: number): void {
    const option = this.popup.optionAt(index);
    this.close();
    if (!option) return;
    this.input.value = option.value;
    this.cfg.onPick(option.value);
  }

  private onKey(e: KeyboardEvent): void {
    const open = this.popup.isOpen;
    const move = e.key === 'Home' || e.key === 'End' ? null : moveFor(e.key, 'vertical');
    if (move && !e.altKey) {
      if (!open) {
        this.open(this.input.value);
        if (!this.popup.isOpen) return;
      }
      this.activate(moveIndex(this.popup.active, move, this.popup.size, false));
    } else if (e.altKey && e.key === 'ArrowDown') {
      this.open(this.input.value);
    } else if (open && e.key === 'Enter' && this.popup.active >= 0) {
      this.take(this.popup.active);
    } else if (open && e.key === 'Escape') {
      this.close();
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  }
}
