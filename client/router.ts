// Picks the screen for the current state. Screens build once and then patch themselves.
import { S } from './state.ts';
import { setConnBanner, watchPublicGames } from './net.ts';
import { renderHome } from './screens/home.ts';
import { renderAbout } from './screens/about.ts';
import { renderResuming } from './screens/resuming.ts';
import { renderStats } from './screens/stats.ts';
import { renderLobby } from './screens/lobby.ts';
import { renderFlagsGame } from './screens/game-flags.ts';
import { renderMapGame } from './screens/game-map.ts';
import { renderResults } from './screens/results.ts';

export function route(): void {
  setConnBanner();
  const room = S.room;
  watchPublicGames(!S.session && !room && !S.showAbout && !S.showStats);
  // While reconnecting to a known game, never show the home screen (a click on "Create"
  // there would abandon the game).
  if (S.session && !room) return renderResuming();
  if (!S.session || !room) {
    if (S.showAbout) return renderAbout();
    return S.showStats ? renderStats() : renderHome();
  }
  if (room.phase === 'lobby') return renderLobby(room);
  if (room.phase === 'playing') return room.settings.mode === 'map' ? renderMapGame(room) : renderFlagsGame(room);
  return renderResults(room);
}
