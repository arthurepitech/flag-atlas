// A seat's round picture: the initial of a person or a bot (coloured by level), a spark for an
// AI model. Used by the lobby, the players' row of a game and the results.
import type { PlayerKind, BotLevel } from '../../shared/protocol.ts';
import { esc } from '../dom.ts';
import { icon } from '../icons.ts';

export function avatar(p: { kind?: PlayerKind; name: string; level?: BotLevel }, className = 'avatar'): string {
  if (p.kind === 'bot') return `<span class="${className} avatar--bot avatar--${esc(p.level ?? '')}">${esc(p.name.charAt(0))}</span>`;
  if (p.kind === 'ai') return `<span class="${className} avatar--ai">${icon('sparkle')}</span>`;
  return `<span class="${className}">${esc(p.name.charAt(0).toUpperCase())}</span>`;
}
