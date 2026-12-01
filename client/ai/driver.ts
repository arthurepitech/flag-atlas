// Plays the AI seats this browser owns (the host's): on each new round every seat asks its own
// model, all at once, each with its own time limit. A model that fails, is too slow or is rate
// limited passes that round and the others are never held up; the host sees why. Answers go
// out as {t: 'answer', as: seat}, which the server accepts from the seat's owner only.
import type { CountryCode, PlayerView, RoomView } from '../../shared/protocol.ts';
import { S } from '../state.ts';
import { send } from '../net.ts';
import { toast } from '../dom.ts';
import { t } from '../i18n.ts';
import { render } from '../render.ts';
import { WorldMap } from '../map/world-map.ts';
import { ask, ProviderError, isProvider } from './providers.ts';
import { getKey, markRefused } from './keys.ts';
import { cleanAnswer, flagPrompt, mapPrompt, nearest, parseLatLon } from './answers.ts';

const MAX_THINKING_MS = 30_000;

let working: string | null = null;           // the round being answered, so it is asked only once
const notes = new Map<string, string>();     // seat id → why it passed this round

// Why the host's model passed the current round, if it did (shown in the players' row).
export const seatNote = (seatId: string): string | undefined => notes.get(seatId);

// Called on every room state from the server.
export function onRoomState(room: RoomView): void {
  const me = S.session?.playerId;
  const g = room.game;
  if (!me || room.phase !== 'playing' || !g || g.paused) return;
  const round = `${room.code}:${g.flag ?? g.target}:${g.index}`;
  if (working === round) return;
  const seats = room.players.filter((p) => p.kind === 'ai' && p.ownerId === me && !g.submitted[p.id]);
  if (!seats.length) return;
  working = round;
  notes.clear();
  void playRound(room, seats, round);
}

// Flags are SVG; vision models want a bitmap. Drawn once per round on a white background,
// 512 px wide, and shared by every seat.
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

async function playRound(room: RoomView, seats: PlayerView[], round: string): Promise<void> {
  const g = room.game;
  if (!g) return;
  const image = g.flag ? flagAsPng(g.flag) : null;
  image?.catch(() => { /* each seat reports the failure as its own reason */ });
  await Promise.all(seats.map((seat) => playSeat(room, seat, round, image)));
  if (working !== round || !notes.size) return;
  // One line for the host, however many models passed.
  const byReason = new Map<string, string[]>();
  for (const seat of seats) {
    const note = notes.get(seat.id);
    if (note) byReason.set(note, [...(byReason.get(note) ?? []), seat.name]);
  }
  toast([...byReason].map(([reason, names]) => `${names.join(', ')}: ${reason}`).join(' · '));
  render();
}

async function playSeat(room: RoomView, seat: PlayerView, round: string, image: Promise<string> | null): Promise<void> {
  const g = room.game;
  if (!g) return;
  const answer = (payload: { text?: string; passed?: boolean; pick?: CountryCode }): void => {
    if (working === round) send({ t: 'answer', round: g.index, as: seat.id, ...payload });
  };
  const provider = isProvider(seat.provider) ? seat.provider : null;
  const key = provider ? getKey(provider) : '';
  if (!provider || !seat.model || !key) {
    notes.set(seat.id, t('aiNoKey'));
    answer({ passed: true });
    return;
  }
  const model = { provider, model: seat.model, key };
  const controller = new AbortController();
  const budget = g.remainingMs == null ? MAX_THINKING_MS : Math.max(1500, Math.min(MAX_THINKING_MS, g.remainingMs - 800));
  const timer = window.setTimeout(() => controller.abort(), budget);
  try {
    if (room.settings.mode === 'map' && g.target) {
      const text = await ask({ ...model, prompt: mapPrompt(S.bundle.countryNames[g.target] ?? g.target), signal: controller.signal });
      const point = parseLatLon(text);
      const data = await WorldMap.load();
      const pick = point ? nearest(data.countries, point.lat, point.lon) : null;
      answer(pick ? { pick } : { passed: true });
    } else if (image) {
      const text = await ask({ ...model, prompt: flagPrompt(S.bundle.name), imagePng: await image, signal: controller.signal });
      const clean = cleanAnswer(text);
      answer(clean ? { text: clean } : { passed: true });
    }
  } catch (error) {
    if (error instanceof ProviderError && (error.status === 401 || error.status === 403)) markRefused(provider);
    notes.set(seat.id, explain(error));
    answer({ passed: true });
  } finally {
    window.clearTimeout(timer);
  }
}
