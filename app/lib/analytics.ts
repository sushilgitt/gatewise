/*
 * Analytics: denied visits (GateStat, one per gate per browsing session, sent
 * by the storefront beacon) and unlocks (UnlockEvent). Days are UTC dates.
 * Pure, so it can be unit-tested; app/routes/app.analytics.tsx loads the rows.
 */

export const UNLOCK_KIND_LABELS: Record<string, string> = {
  passcode: "Passcode",
  secret_link: "Secret link",
  confirm: "Confirmed prompt",
  ip: "IP address",
  newsletter: "Newsletter signup",
  klaviyo_member: "Klaviyo membership",
};

export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];

export type StatRow = { gateId: string; day: Date; denied: number };
export type UnlockRow = { gateId: string | null; kind: string; createdAt: Date };

export interface Summary {
  totals: { denied: number; unlocks: number; rate: number | null };
  daily: { day: string; denied: number; unlocks: number }[];
  byGate: { id: string; name: string; denied: number; unlocks: number; rate: number | null }[];
  byKind: { kind: string; count: number }[];
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const rate = (unlocks: number, denied: number) => (denied > 0 ? Math.min(1, unlocks / denied) : null);

/** First UTC day of a range ending today, inclusive. */
export function rangeStart(days: number, today = new Date()) {
  const start = new Date(`${dayKey(today)}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return start;
}

export function parseRange(raw: string | null): Range {
  const n = Number(raw);
  return (RANGES as readonly number[]).includes(n) ? (n as Range) : 30;
}

export function summarize(args: {
  stats: StatRow[];
  unlocks: UnlockRow[];
  gates: { id: string; name: string }[];
  days: number;
  today?: Date;
}): Summary {
  const start = rangeStart(args.days, args.today);
  const daily = new Map<string, { denied: number; unlocks: number }>();
  for (let i = 0; i < args.days; i++) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    daily.set(dayKey(d), { denied: 0, unlocks: 0 });
  }

  const gates = new Map(args.gates.map((g) => [g.id, { id: g.id, name: g.name, denied: 0, unlocks: 0 }]));
  const gateRow = (id: string) => {
    let row = gates.get(id);
    if (!row) gates.set(id, (row = { id, name: "Deleted gate", denied: 0, unlocks: 0 }));
    return row;
  };
  const kinds = new Map<string, number>();
  let denied = 0;
  let unlocks = 0;

  for (const s of args.stats) {
    const slot = daily.get(dayKey(s.day));
    if (!slot) continue;
    slot.denied += s.denied;
    gateRow(s.gateId).denied += s.denied;
    denied += s.denied;
  }
  for (const u of args.unlocks) {
    const slot = daily.get(dayKey(u.createdAt));
    if (!slot) continue;
    slot.unlocks++;
    if (u.gateId) gateRow(u.gateId).unlocks++;
    kinds.set(u.kind, (kinds.get(u.kind) ?? 0) + 1);
    unlocks++;
  }

  return {
    totals: { denied, unlocks, rate: rate(unlocks, denied) },
    daily: [...daily].map(([day, v]) => ({ day, ...v })),
    byGate: [...gates.values()]
      .filter((g) => g.denied || g.unlocks)
      .map((g) => ({ ...g, rate: rate(g.unlocks, g.denied) }))
      .sort((a, b) => b.denied - a.denied || b.unlocks - a.unlocks),
    byKind: [...kinds].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
  };
}

/** Parses the beacon body: up to 10 gate ids. */
export function parseBeacon(text: string): string[] | null {
  try {
    const body = JSON.parse(text) as { ids?: unknown };
    if (!Array.isArray(body.ids)) return null;
    return [...new Set(body.ids.map(String).filter((id) => /^[\w-]{1,40}$/.test(id)))].slice(0, 10);
  } catch {
    return null;
  }
}
