// A select-only combobox (WAI-ARIA APG pattern), drawn like the other fields.
//   closed: Down, Up, Enter, Space, Home, End or a letter open the list
//   open:   Up, Down, Home, End, Page Up, Page Down move; Enter, Space or Tab choose;
//           Escape closes without a change; letters jump to the next matching option
// A click outside closes the list; on phones it opens as a sheet at the bottom of the screen.
import { esc, within } from '../dom.ts';
import { icon } from '../icons.ts';
import { ListPopup, type ListOption } from './popup.ts';
import { TypeBuffer, isPrintable, moveFor, moveIndex, typeAhead } from './keys.ts';

export interface SelectConfig<T extends string> {
  id: string;          // id of the field (the combobox element)
  labelledBy: string;  // id of its visible label
  title: string;       // the label's text, on top of the list on phones
  onChange: (value: T) => void;
}

export interface SelectState<T extends string> {
  options?: { value: T; label: string }[];
  value?: T;
  disabled?: boolean;
}

export class Select<T extends string> {
  private readonly cfg: SelectConfig<T>;
  private readonly field: HTMLDivElement;
  private readonly shown: HTMLSpanElement;
  private readonly popup: ListPopup;
  private readonly typed = new TypeBuffer();
  private options: ListOption[] = [];
  private value: T | null = null;
  private disabled = false;

  constructor(host: HTMLElement, cfg: SelectConfig<T>) {
    this.cfg = cfg;
    host.classList.add('ui-select');
    host.innerHTML = `<div class="ui-field ui-select__field" role="combobox" id="${esc(cfg.id)}" tabindex="0" aria-haspopup="listbox"
      aria-expanded="false" aria-controls="${esc(cfg.id)}-list" aria-labelledby="${esc(cfg.labelledBy)}"
      ><span class="ui-select__value"></span>${icon('chevron', 'icon ui-chevron')}</div>`;
    this.field = within<HTMLDivElement>(host, '[role="combobox"]');
    this.shown = within<HTMLSpanElement>(host, '.ui-select__value');
    this.popup = new ListPopup(host, {
      id: `${cfg.id}-list`, labelledBy: cfg.labelledBy, title: cfg.title, sheet: true,
      onPick: (index) => { this.choose(index); this.field.focus(); },
      onDismiss: () => this.close(),
    });
    this.field.addEventListener('click', () => (this.popup.isOpen ? this.close() : this.open(this.selectedIndex())));
    this.field.addEventListener('keydown', (e) => this.onKey(e));
    this.field.addEventListener('blur', () => { if (this.popup.isOpen) this.close(); });
  }

  update({ options, value, disabled }: SelectState<T>): void {
    const changed = !!options && !sameOptions(options, this.options);
    if (options && changed) this.options = options;
    if (value !== undefined) this.value = value;
    if (disabled !== undefined) this.setDisabled(disabled);
    this.shown.textContent = this.options.find((o) => o.value === this.value)?.label ?? '';
    // An open list stays open across unrelated updates (another player joining, say).
    if (this.popup.isOpen && (changed || this.disabled)) this.close();
  }

  private setDisabled(disabled: boolean): void {
    this.disabled = disabled;
    this.field.tabIndex = disabled ? -1 : 0;
    this.field.setAttribute('aria-disabled', String(disabled));
  }

  private selectedIndex(): number {
    return this.options.findIndex((o) => o.value === this.value);
  }

  private open(active: number): void {
    if (this.disabled) return;
    this.popup.setOptions(this.options, this.value);
    this.popup.open(this.field);
    this.field.setAttribute('aria-expanded', 'true');
    this.activate(active < 0 ? 0 : active);
  }

  private close(): void {
    this.popup.close();
    this.field.setAttribute('aria-expanded', 'false');
    this.field.removeAttribute('aria-activedescendant');
  }

  private activate(index: number): void {
    const id = this.popup.setActive(index);
    if (id) this.field.setAttribute('aria-activedescendant', id);
  }

  private choose(index: number): void {
    const option = this.options[index];
    this.close();
    if (!option || option.value === this.value) return;
    this.value = option.value as T;
    this.shown.textContent = option.label;
    this.cfg.onChange(option.value as T);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.disabled) return;
    const open = this.popup.isOpen;
    const current = open ? this.popup.active : this.selectedIndex();
    if (isPrintable(e)) {
      const found = typeAhead(this.options.map((o) => o.label), this.typed.push(e.key, e.timeStamp), current);
      if (found >= 0) (open ? this.activate(found) : this.open(found));
      e.preventDefault();
      return;
    }
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') this.open(current);
      else if (e.key === 'Home') this.open(0);
      else if (e.key === 'End') this.open(this.options.length - 1);
      else return;
      e.preventDefault();
      return;
    }
    const move = moveFor(e.key, 'vertical');
    if (move && !(e.altKey && e.key === 'ArrowUp')) {
      this.activate(moveIndex(current, move, this.options.length, false));
    } else if (e.key === 'Enter' || e.key === ' ' || (e.altKey && e.key === 'ArrowUp')) {
      this.choose(current);
    } else if (e.key === 'Tab') {
      this.choose(current);
      return; // focus moves on as usual
    } else if (e.key === 'Escape') {
      this.close();
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  }
}

const sameOptions = (a: readonly ListOption[], b: readonly ListOption[]): boolean =>
  a.length === b.length && a.every((o, i) => o.value === b[i]?.value && o.label === b[i]?.label);
