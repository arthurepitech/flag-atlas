// A choice among a few options (WAI-ARIA radio group): a segmented control, or chips that
// wrap. One tab stop for the group; arrow keys, Home and End move and choose at once.
import { esc } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import { moveFor, moveIndex } from './keys.ts';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;        // a second line, smaller (segmented only)
  icon?: IconName;
  lead?: string;        // text before the label, such as a flag emoji (decorative)
}

export interface ChoiceConfig<T extends string> {
  variant: 'segmented' | 'chips';
  labelledBy?: string;  // id of a visible label, or
  label?: string;       // a name when there is none on screen
  onChange: (value: T) => void;
}

export interface ChoiceState<T extends string> {
  options?: ChoiceOption<T>[];
  value?: T;
  disabled?: boolean;
}

export class ChoiceGroup<T extends string> {
  private readonly root: HTMLElement;
  private readonly cfg: ChoiceConfig<T>;
  private options: ChoiceOption<T>[] = [];
  private value: T | null = null;
  private disabled = false;

  // `root` becomes the group and keeps its id.
  constructor(root: HTMLElement, cfg: ChoiceConfig<T>) {
    this.root = root;
    this.cfg = cfg;
    root.classList.add('ui-choice', `ui-choice--${cfg.variant}`);
    root.setAttribute('role', 'radiogroup');
    if (cfg.labelledBy) root.setAttribute('aria-labelledby', cfg.labelledBy);
    else if (cfg.label) root.setAttribute('aria-label', cfg.label);
    root.addEventListener('click', (e) => {
      const item = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[role="radio"]') : null;
      if (item && !this.disabled) this.choose(this.items().indexOf(item));
    });
    root.addEventListener('keydown', (e) => this.onKey(e));
  }

  update({ options, value, disabled }: ChoiceState<T>): void {
    if (value !== undefined) this.value = value;
    if (disabled !== undefined) this.disabled = disabled;
    if (options && !sameOptions(options, this.options)) {
      this.options = options;
      this.render();
    }
    this.paint();
  }

  private items(): HTMLButtonElement[] {
    return [...this.root.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  }

  private render(): void {
    const focused = document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement);
    this.root.innerHTML = this.options.map((o) => `<button type="button" role="radio" class="ui-choice__item" data-value="${esc(o.value)}">
        ${o.icon ? icon(o.icon) : ''}${o.lead ? `<span class="ui-choice__lead" aria-hidden="true">${esc(o.lead)}</span>` : ''}
        <span class="ui-choice__text"><span class="ui-choice__label">${esc(o.label)}</span>${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</span>
      </button>`).join('');
    if (focused) this.paint(true);
  }

  // Checked state, the one tab stop (the checked item, or the first) and the disabled state.
  private paint(refocus = false): void {
    const items = this.items();
    const checked = Math.max(0, this.options.findIndex((o) => o.value === this.value));
    items.forEach((item, i) => {
      const on = this.options[i]?.value === this.value;
      item.setAttribute('aria-checked', String(on));
      item.tabIndex = i === checked ? 0 : -1;
      item.disabled = this.disabled;
    });
    this.root.setAttribute('aria-disabled', String(this.disabled));
    if (refocus) items[checked]?.focus();
  }

  private choose(index: number): void {
    const option = this.options[index];
    if (!option) return;
    const changed = option.value !== this.value;
    this.value = option.value;
    this.paint();
    this.items()[index]?.focus();
    if (changed) this.cfg.onChange(option.value);
  }

  private onKey(e: KeyboardEvent): void {
    const move = moveFor(e.key, 'both');
    if (!move || this.disabled) return;
    const current = this.items().findIndex((item) => item === document.activeElement);
    e.preventDefault();
    this.choose(moveIndex(current, move, this.options.length, true));
  }
}

const sameOptions = <T extends string>(a: readonly ChoiceOption<T>[], b: readonly ChoiceOption<T>[]): boolean =>
  a.length === b.length && a.every((o, i) => {
    const other = b[i];
    return !!other && o.value === other.value && o.label === other.label && o.hint === other.hint && o.icon === other.icon && o.lead === other.lead;
  });
