// Minimal structured logger: one short line per event, filtered by LOG_LEVEL.
//   INFO  [ABCD] game started players=2 flags=50 region=europe
// Under systemd, journald adds the timestamp; set LOG_TIMESTAMPS=1 elsewhere to include one.

type Level = 'debug' | 'info' | 'warn' | 'error';
type Fields = Record<string, unknown>;

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const configured = String(process.env.LOG_LEVEL || 'info').toLowerCase() as Level;
const threshold = LEVELS[configured] ?? LEVELS.info;
const withTime = process.env.LOG_TIMESTAMPS === '1' || (!process.env.INVOCATION_ID && process.stdout.isTTY);

function format(value: unknown): string {
  const s = String(value);
  return /[\s="]/.test(s) ? JSON.stringify(s) : s;
}

function write(level: Level, scope: string | null, message: string, fields?: Fields): void {
  if (LEVELS[level] < threshold) return;
  let line = `${level.toUpperCase().padEnd(5)} ${scope ? `[${scope}] ` : ''}${message}`;
  for (const [k, v] of Object.entries(fields || {})) {
    if (v !== undefined && v !== null && v !== '') line += ` ${k}=${format(v)}`;
  }
  if (withTime) line = `${new Date().toISOString()} ${line}`;
  (LEVELS[level] >= LEVELS.warn ? process.stderr : process.stdout).write(`${line}\n`);
}

export interface Logger {
  debug(msg: string, fields?: Fields): void;
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
  scope(scope: string): Logger;
}

function make(scope: string | null): Logger {
  return {
    debug: (msg, fields) => write('debug', scope, msg, fields),
    info: (msg, fields) => write('info', scope, msg, fields),
    warn: (msg, fields) => write('warn', scope, msg, fields),
    error: (msg, fields) => write('error', scope, msg, fields),
    scope: (s) => make(s),
  };
}

// log.info('msg', { k: v }) or log.scope('ABCD').info('msg', { k: v })
export const log = make(null);
