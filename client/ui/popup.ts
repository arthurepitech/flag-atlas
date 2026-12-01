// The list that opens under a select or a combobox: its options, the active one (shown with
// aria-activedescendant, focus stays on the field), and where it opens: below the field, above
// it when there is more room there, or as a sheet at the bottom of a phone screen.
import { esc, within } from '../dom.ts';
import { icon } from '../icons.ts';

export interface ListOption {
  value: string;
  label: string;
}

interface PopupConfig {
  id: string;           // id of the listbox, named by the field's aria-controls
  labelledBy: string;   // id of the field's visible label
  title: string;        // that label's text, shown on top of the sheet
  sheet: boolean;       // may open as a bottom sheet on phones
  onPick: (index: number) => void;
  onDismiss: () => void;
}

const SHEET_MEDIA = '(max-width: 560px)';
const MAX_HEIGHT = 320;
const MIN_HEIGHT = 132;
const MARGIN = 8;

export class ListPopup {
  active = -1;
  private options: ListOption[] = [];
  private readonly box: HTMLDivElement;
  private readonly list: HTMLUListElement;
  private readonly backdrop: HTMLDivElement;
  private anchor: HTMLElement | null = null;
  private readonly owner: HTMLElement;
  private readonly cfg: PopupConfig;

  constructor(owner: HTMLElement, cfg: PopupConfig) {
    this.owner = owner;
    this.cfg = cfg;
    owner.insertAdjacentHTML('beforeend', `
      <div class="ui-backdrop" hidden></div>
      <div class="ui-popup" hidden>
        <p class="ui-popup__title" aria-hidden="true">${esc(cfg.title)}</p>
        <ul class="ui-popup__list" role="listbox" id="${esc(cfg.id)}" aria-labelledby="${esc(cfg.labelledBy)}" tabindex="-1"></ul>
      </div>`);
    this.box = within<HTMLDivElement>(owner, '.ui-popup');
    this.list = within<HTMLUListElement>(owner, '.ui-popup__list');
    this.backdrop = within<HTMLDivElement>(owner, '.ui-backdrop');
    // The field keeps the focus: a press on the list must not blur it.
    this.box.addEventListener('pointerdown', (e) => e.preventDefault());
    this.list.addEventListener('click', (e) => {
      const index = this.indexOf(e.target);
      if (index >= 0) cfg.onPick(index);
    });
    this.list.addEventListener('pointermove', (e) => {
      const index = this.indexOf(e.target);
      if (index >= 0 && index !== this.active) this.setActive(index, false);
    });
    this.backdrop.addEventListener('click', () => cfg.onDismiss());
  }

  get isOpen(): boolean {
    return !this.box.hidden;
  }

  get size(): number {
    return this.options.length;
  }

  labels(): string[] {
    return this.options.map((o) => o.label);
  }

  optionAt(index: number): ListOption | undefined {
    return this.options[index];
  }

  // `current` is the committed value, marked with a check (a select's value).
  setOptions(options: ListOption[], current: string | null = null): void {
    this.options = options;
    this.active = -1;
    this.list.innerHTML = options.map((o, i) => `<li class="ui-option${o.value === current ? ' is-current' : ''}" role="option"
      id="${esc(this.cfg.id)}-${i}" data-index="${i}" aria-selected="false"><span>${esc(o.label)}</span>${o.value === current ? icon('check') : ''}</li>`).join('');
  }

  // Returns the id of the active option, for the field's aria-activedescendant ('' for none).
  setActive(index: number, scroll = true): string {
    this.list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    this.active = index;
    const li = index >= 0 ? this.list.querySelector<HTMLLIElement>(`[data-index="${index}"]`) : null;
    if (!li) return '';
    li.setAttribute('aria-selected', 'true');
    if (scroll) this.reveal(li);
    return li.id;
  }

  open(anchor: HTMLElement): void {
    this.anchor = anchor;
    const sheet = this.cfg.sheet && window.matchMedia(SHEET_MEDIA).matches;
    this.box.hidden = false;
    this.backdrop.hidden = !sheet;
    this.box.classList.toggle('is-sheet', sheet);
    if (!sheet) this.place();
    document.addEventListener('pointerdown', this.onOutside, true);
    window.addEventListener('resize', this.onResize);
  }

  close(): void {
    this.box.hidden = true;
    this.backdrop.hidden = true;
    this.anchor = null;
    document.removeEventListener('pointerdown', this.onOutside, true);
    window.removeEventListener('resize', this.onResize);
  }

  // Below the field, or above it when it does not fit below and there is more room above.
  // Never wider than the field and never taller than the room left on screen.
  private place(): void {
    if (!this.anchor) return;
    const rect = this.anchor.getBoundingClientRect();
    const view = window.visualViewport;
    const bottom = view ? view.offsetTop + view.height : window.innerHeight;
    const top = document.querySelector('.appbar')?.getBoundingClientRect().bottom ?? 0;
    const below = bottom - rect.bottom - MARGIN * 2;
    const above = rect.top - top - MARGIN * 2;
    this.box.style.maxHeight = '';
    const wanted = Math.min(MAX_HEIGHT, this.box.scrollHeight);
    const up = below < wanted && above > below;
    this.box.classList.toggle('is-above', up);
    this.box.style.maxHeight = `${Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, up ? above : below))}px`;
  }

  private reveal(li: HTMLElement): void {
    const list = this.list;
    if (li.offsetTop < list.scrollTop) list.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = li.offsetTop + li.offsetHeight - list.clientHeight;
  }

  private indexOf(target: EventTarget | null): number {
    const li = target instanceof Element ? target.closest<HTMLElement>('[role="option"]') : null;
    return li ? Number(li.dataset.index) : -1;
  }

  private readonly onOutside = (e: PointerEvent): void => {
    // A screen rebuilt while the list was open: nothing left to close but the listener.
    if (!this.owner.isConnected) return this.close();
    if (!(e.target instanceof Node) || !this.owner.contains(e.target)) this.cfg.onDismiss();
  };

  private readonly onResize = (): void => {
    if (this.box.classList.contains('is-sheet')) return;
    this.place();
  };
}
