// Game rules and limits, shared by the room manager, the public view and persistence.
import type { BotLevel, CountOption, FeedbackMode, Mode, Settings } from '../../shared/protocol.ts';

export const MAX_PLAYERS = 2;
export const MIN_PLAYERS = 2;

// Lobby options (what the host can pick).
export const COUNT_OPTIONS: CountOption[] = [10, 20, 50, 100, 'all'];
export const TIMER_OPTIONS = [0, 10, 15, 20, 30, 60]; // seconds per flag, 0 = no timer
export const FEEDBACK_OPTIONS: FeedbackMode[] = ['end', 'live']; // results at the end only, or own result after each answer
export const MODE_OPTIONS: Mode[] = ['flags', 'map']; // name the flag, or place the named country on a blank map
export const BOT_OPTIONS: BotLevel[] = ['novice', 'casual', 'expert', 'atlas'];
export const DEFAULT_SETTINGS: Settings = {
  mode: 'flags', continent: 'all', count: 'all', timer: 0, feedback: 'end', mapHints: true,
};

// Timing.
export const TIMER_GRACE_MS = 400;  // network slack before a late answer is refused
export const PAUSE_AFTER_MS = 2000; // a player offline this long pauses the game
export const MIN_RESUME_MS = 5000;  // time left on the clock when a paused round resumes, at least
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

// Abuse limits.
export const MAX_ROOMS = 500;
export const MAX_CREATES_PER_MINUTE = 5;
