// Plays the AI seat this browser owns: on each new round it asks the model, then answers for
// it with {t: 'answer', as: seat}. The server checks that only this player may do so.
import type { CountryCode, RoomView } from '../../shared/protocol.ts';
import { S } from '../state.ts';
import { send } from '../net.ts';
import { toast } from '../dom.ts';
import { t } from '../i18n.ts';
import { store, KEYS } from '../storage.ts';
import { WorldMap } from '../map/world-map.ts';
import { ask, ProviderError, type ProviderId } from './providers.ts';
import { getKey } from './keys.ts';
import { cleanAnswer, flagPrompt, mapPrompt, nearest, parseLatLon } from './answers.ts';

export interface AiModel {
  provider: ProviderId;
  model: string;
}

const MAX_THINKING_MS = 30_000;

let working: string | null = null; // the round being answered, so it is asked only once
let warned = false;

export function useModel(model: AiModel): void {
  store.set('sessionStorage', KEYS.aiModel, model);
  warned = false;
}

export const currentModel = (): AiModel | null => store.get<AiModel>('sessionStorage', KEYS.aiModel);

// Called on every room state from the server.
export function onRoomState(room: RoomView): void {
  const me = S.session?.playerId;
  const seat = me ? room.players.find((p) => p.kind === 'ai' && p.ownerId === me) : undefined;
  const g = room.game;
  if (!seat || room.phase !== 'playing' || !g || g.paused || g.submitted[seat.id]) return;
  const round = `${room.code}:${g.flag ?? g.target}:${g.index}`;
  if (working === round) return;
  working = round;
  void playRound(room, seat.id, round);
}

// Flags are SVG; vision models want a bitmap. Drawn on a white background, 512 px wide.
async function flagAsPng(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    const ratio = img.naturalWidth ? img.naturalHeight / img.naturalWidth : 2 / 3;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round(512 * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function explain(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') return t('aiTooSlow');
  if (error instanceof ProviderError) {
    if (error.status === 401 || error.status === 403) return t('aiBadKey');
    if (error.status === 404) return t('aiUnknownModel');
    if (error.status === 429) return t('aiRateLimit');
  }
  return t('aiUnreachable');
}

async function playRound(room: RoomView, seatId: string, round: string): Promise<void> {
  const g = room.game;
  if (!g) return;
  const answer = (payload: { text?: string; passed?: boolean; pick?: CountryCode }): void => {
    if (working === round) send({ t: 'answer', round: g.index, as: seatId, ...payload });
  };
  const model = currentModel();
  const key = model ? getKey(model.provider) : '';
  if (!model || !key) {
    if (!warned) toast(t('aiNoKey'));
    warned = true;
    answer({ passed: true });
    return;
  }
  const controller = new AbortController();
  const budget = g.remainingMs == null ? MAX_THINKING_MS : Math.max(1500, Math.min(MAX_THINKING_MS, g.remainingMs - 800));
  const timer = window.setTimeout(() => controller.abort(), budget);
  try {
    if (room.settings.mode === 'map' && g.target) {
      const text = await ask({ ...model, key, prompt: mapPrompt(S.bundle.countryNames[g.target] ?? g.target), signal: controller.signal });
      const point = parseLatLon(text);
      const data = await WorldMap.load();
      const pick = point ? nearest(data.countries, point.lat, point.lon) : null;
      answer(pick ? { pick } : { passed: true });
    } else if (g.flag) {
      const imagePng = await flagAsPng(g.flag);
      const text = await ask({ ...model, key, prompt: flagPrompt(S.bundle.name), imagePng, signal: controller.signal });
      const clean = cleanAnswer(text);
      answer(clean ? { text: clean } : { passed: true });
    }
  } catch (error) {
    toast(`${model.model}: ${explain(error)}`);
    answer({ passed: true });
  } finally {
    window.clearTimeout(timer);
  }
}
