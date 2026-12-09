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

/** Tickers whose SMA 150 cross matches `pick`, as `SYM (slope, +x.x%)`. Each ticker once. */
function highlights(lists: ListCrossings[], pick: (c: Cross) => boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of lists) {
    for (const i of l.items) {
      const c = i.crosses.find((x) => x.period === 150 && pick(x));
      if (!c || seen.has(i.symbol)) continue;
      seen.add(i.symbol);
      out.push(c.slope ? `${i.symbol} (${SLOPE_WORD[c.slope]}, ${signed(c.distancePct)})` : `${i.symbol} (${signed(c.distancePct)})`);
    }
  }
  return out;
}

/** The owner's buy setup: crossed above SMA 150 while the 150 line is flat or rising. */
const isSetup = (c: Cross) => c.dir === 'above' && (c.slope === 'up' || c.slope === 'flat');
/** The warning: fell below SMA 150, whatever the line's direction. */
const isBreak = (c: Cross) => c.dir === 'below';

/** `prefix a, b, c` lines of at most ~900 chars, so split() can keep parts under MAX_PART. */
function wrap(prefix: string, items: string[]): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  for (const it of items) {
    if (cur.length && prefix.length + cur.join(', ').length + 2 + it.length > 900) {
      out.push(prefix + cur.join(', '));
      cur = [];
    }
    cur.push(it);
  }
  if (cur.length) out.push(prefix + cur.join(', '));
  return out;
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
    const setups = highlights(lists, isSetup);
    const breaks = highlights(lists, isBreak);
    if (setups.length || breaks.length) lines.push('');
    if (setups.length) lines.push(...wrap('⭐ SMA 150 setup: ', setups));
    if (breaks.length) lines.push(...wrap('🔴 Below SMA 150: ', breaks));
    for (const b of blocks) lines.push('', ...b);
  }
  if (failed.length) lines.push('', ...wrap('Could not load: ', failed));
  return split(lines);
}
