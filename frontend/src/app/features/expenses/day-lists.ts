import { Day, Entry } from '../../core/api/models';

/** The home screen's list: the last five (the server's EntryService.RECENT) */
const RECENT = 5;

/** The server's order: newest date, then newest created, then id, descending (EntryDays.NEWEST_FIRST) */
function newer(a: Entry, b: Entry): boolean {
  if (a.entryDate !== b.entryDate) return a.entryDate > b.entryDate;
  const at = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return at !== 0 ? at > 0 : a.id > b.id;
}

/** Puts an entry where the server would, leaving the others in the server's order */
function insert(list: Entry[], entry: Entry): Entry[] {
  const at = list.findIndex((e) => newer(entry, e));
  return at < 0 ? [...list, entry] : [...list.slice(0, at), entry, ...list.slice(at)];
}

const cents = (v: string) => Math.round(Number(v) * 100);

/**
 * The server's last entries as they are after what was just done here (D-46, D-47): without the
 * hidden ones, and with the extra ones it does not hold yet.
 */
export function recentWith(server: Entry[], extra: Entry[], hidden: ReadonlySet<string>): Entry[] {
  const kept = hidden.size ? server.filter((e) => !hidden.has(e.id)) : server;
  const added = extra.filter((e) => !hidden.has(e.id) && !kept.some((k) => k.id === e.id));
  return added.length ? added.reduce(insert, kept).slice(0, Math.max(RECENT, server.length)) : kept;
}

/** The same for a cycle's days: their totals follow, an emptied day goes and a new one comes. */
export function daysWith(server: Day[], extra: Entry[], hidden: ReadonlySet<string>): Day[] {
  const held = new Set(server.flatMap((d) => d.entries.map((e) => e.id)));
  const added = extra.filter((e) => !hidden.has(e.id) && !held.has(e.id));
  if (!added.length && ![...hidden].some((id) => held.has(id))) return server;

  const dates = new Set([...server.map((d) => d.date), ...added.map((e) => e.entryDate)]);
  const of = new Map(server.map((d) => [d.date, d]));
  return [...dates].sort().reverse().flatMap((date) => {
    const day = of.get(date) ?? { date, spent: '0.00', extra: '0.00', entries: [] };
    const out = day.entries.filter((e) => hidden.has(e.id));
    const inn = added.filter((e) => e.entryDate === date);
    if (!out.length && !inn.length) return [day];
    const entries = inn.reduce(insert, day.entries.filter((e) => !hidden.has(e.id)));
    if (!entries.length) return [];
    const total = (start: string, type: Entry['type']) => {
      const sum = (list: Entry[]) => list.filter((e) => e.type === type).reduce((t, e) => t + cents(e.amount), 0);
      return ((cents(start) + sum(inn) - sum(out)) / 100).toFixed(2);
    };
    return [{ date, spent: total(day.spent, 'EXPENSE'), extra: total(day.extra, 'INCOME'), entries }];
  });
}
