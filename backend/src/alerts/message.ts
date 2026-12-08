import type { Cross, Slope } from '../sma/sma.js';

export interface ListCrossings {
  list: string;
  items: { symbol: string; crosses: Cross[] }[];
}

const MAX_PART = 1000;
const SLOPE_WORD: Record<Slope, string> = { up: 'rising', flat: 'flat', down: 'falling' };

/** `2026-12-07` -> `Mon 7 Dec` (computed in UTC, so the host timezone never matters). */
function shortDate(sessionDate: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).formatToParts(new Date(`${sessionDate}T00:00:00Z`));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('weekday')} ${get('day')} ${get('month')}`;
}

function signed(pct: number): string {
  const text = Math.abs(pct).toFixed(1);
  return `${pct < 0 && text !== '0.0' ? '-' : '+'}${text}%`;
}

function describe(c: Cross): string {
  const inner = c.slope ? `${SLOPE_WORD[c.slope]}, ${signed(c.distancePct)}` : signed(c.distancePct);
  return `SMA ${c.period} (${inner})`;
}

function linesFor(symbol: string, crosses: Cross[]): string[] {
  const out: string[] = [];
  const above = crosses.filter((c) => c.dir === 'above');
  const below = crosses.filter((c) => c.dir === 'below');
  if (above.length) out.push(`${symbol} ⬆️ crossed above ${above.map(describe).join(', ')}`);
  if (below.length) out.push(`${symbol} ⬇️ fell below ${below.map(describe).join(', ')}`);
  return out;
}

/** Splits lines into parts of at most MAX_PART chars, only between lines. */
function split(lines: string[]): string[] {
  const parts: string[][] = [[]];
  let size = 0;
  for (const line of lines) {
    const cur = parts[parts.length - 1];
    const add = line.length + (cur.length ? 1 : 0);
    if (cur.length && size + add > MAX_PART) {
      parts.push([line]);
      size = line.length;
    } else {
      cur.push(line);
      size += add;
    }
  }
  return parts
    .map((p) => {
      while (p.length && p[0] === '') p.shift();
      while (p.length && p[p.length - 1] === '') p.pop();
      return p.join('\n');
    })
    .filter(Boolean);
}

export function buildMessage(
  name: string,
  sessionDate: string,
  lists: ListCrossings[],
  failed: string[],
): string[] {
  const date = shortDate(sessionDate);
  const blocks: string[][] = [];
  for (const l of lists) {
    const lines = l.items.flatMap((i) => linesFor(i.symbol, i.crosses));
    if (lines.length) blocks.push([l.list, ...lines]);
  }
  const lines: string[] = [];
  if (blocks.length === 0) {
    lines.push(`Good morning ${name}, no crossings on ${date}.`);
  } else {
    lines.push(`Good morning ${name} 👋 Crossings on ${date}:`);
    for (const b of blocks) lines.push('', ...b);
  }
  if (failed.length) {
    lines.push('');
    const prefix = 'Could not load: ';
    let cur: string[] = [];
    for (const sym of failed) {
      if (cur.length && prefix.length + cur.join(', ').length + 2 + sym.length > 900) {
        lines.push(prefix + cur.join(', '));
        cur = [];
      }
      cur.push(sym);
    }
    lines.push(prefix + cur.join(', '));
  }
  return split(lines);
}
