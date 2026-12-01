// Player actions shared by several screens.
import type { CountryCode } from '../shared/protocol.ts';
import { S } from './state.ts';
import { t } from './i18n.ts';
import { send } from './net.ts';
import { forgetGame } from './session.ts';
import { render } from './render.ts';

export function leave(): void {
  // Code and token: if this is queued while offline, the server can still find the player.
  send({ t: 'leave', code: S.session?.code, token: S.session?.token });
  forgetGame();
  S.mistakesOnly = false;
  render();
}

export function stopGame(): void {
  if (confirm(t('confirmStop'))) send({ t: 'stop' });
}

export interface AnswerPayload {
  text?: string;
  passed?: boolean;
  pick?: CountryCode;
}

// Sends this round's answer once; only locks the round when it really left.
export function submitAnswer(payload: AnswerPayload): void {
  const g = S.room?.game;
  if (!g || !S.session || S.answeredRound === g.index || g.submitted[S.session.playerId]) return;
  if (send({ t: 'answer', round: g.index, ...payload })) S.answeredRound = g.index;
}
