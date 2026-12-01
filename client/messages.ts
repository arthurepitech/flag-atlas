// Messages from the server: state updates, then render.
import type { ServerMessage } from '../shared/protocol.ts';
import { S } from './state.ts';
import { t, isUiKey, setLanguage } from './i18n.ts';
import { toast } from './dom.ts';
import { saveSession, forgetGame } from './session.ts';
import { render } from './render.ts';
import { showFeedback } from './screens/game-shared.ts';
import { onRoomState } from './ai/driver.ts';

export async function handleMessage(msg: ServerMessage): Promise<void> {
  switch (msg.t) {
    case 'joined':
      saveSession(msg);
      if (S.bundle.code !== msg.lang) {
        await setLanguage(msg.lang);
        if (S.room) render();
      }
      break;

    case 'state': {
      S.room = msg.room;
      // An answer lost with a dying connection: the server says we haven't answered, so unlock.
      const g = msg.room.game;
      if (g && S.answeredRound === g.index && S.session && !g.submitted[S.session.playerId]) S.answeredRound = -1;
      render();
      onRoomState(msg.room);
      break;
    }

    case 'resumeFailed':
      if (msg.reason === 'inUse') {
        // Our remembered player is playing in another tab: stay on the invite to join as someone else.
        S.session = null;
        S.room = null;
      } else {
        forgetGame(); // the room no longer exists
      }
      render();
      break;

    case 'feedback':
      showFeedback(msg);
      break;

    case 'error':
      toast(t(isUiKey(msg.key) ? msg.key : 'error.generic', { n: S.room?.maxPlayers }));
      break;

    case 'publicGames':
      S.publicGames = msg.games;
      render();
      break;

    case 'kicked':
      forgetGame();
      toast(t('kicked'));
      render();
      break;

    default:
  }
}
