// An on/off switch: a real checkbox (role="switch") drawn as a track and a thumb, with the
// whole label as the target.
import { esc } from '../dom.ts';

export interface SwitchConfig {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
}

export const switchHtml = ({ id, label, checked, disabled = false }: SwitchConfig): string =>
  `<label class="ui-switch">
    <input class="ui-switch__input" type="checkbox" role="switch" id="${esc(id)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
    <span class="ui-switch__track" aria-hidden="true"></span>
    <span class="ui-switch__label">${esc(label)}</span>
  </label>`;
