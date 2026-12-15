// Training records: every landed jump is kept, grouped by hill, gate and a wind band.

export interface JumpRecord {
  hill: string;
  gate: number;
  /** wind along the slope (m/s), + = headwind */
  wind: number;
  distance: number;
  points: number;
  landing: string;
  /** local date and time, "YYYY-MM-DD HH:MM" */
  date: string;
}

export interface WindBand {
  id: string;
  label: string;
  min: number;
  max: number;
}

/** Wind bands ("more or less the same wind"): calm is within ±0.5 m/s. */
export const WIND_BANDS: WindBand[] = [
  { id: 'tail2', label: 'silny w plecy (poniżej −1,5)', min: -Infinity, max: -1.5 },
  { id: 'tail', label: 'w plecy (−1,5 … −0,5)', min: -1.5, max: -0.5 },
  { id: 'calm', label: 'słaby (−0,5 … +0,5)', min: -0.5, max: 0.5 },
  { id: 'head', label: 'pod narty (+0,5 … +1,5)', min: 0.5, max: 1.5 },
  { id: 'head2', label: 'silny pod narty (powyżej +1,5)', min: 1.5, max: Infinity },
];

export function windBand(wind: number): WindBand {
  return WIND_BANDS.find((b) => wind >= b.min && wind < b.max) ?? WIND_BANDS[2];
}

export interface RecordFilter {
  hill?: string;
  /** undefined = all gates */
  gate?: number;
  /** wind band id, undefined = all */
  wind?: string;
}

export function matches(r: JumpRecord, f: RecordFilter): boolean {
  return (!f.hill || r.hill === f.hill) && (f.gate === undefined || r.gate === f.gate) && (!f.wind || windBand(r.wind).id === f.wind);
}

/** Best first: longer distance, then more points, then earlier date. */
export function rank(list: JumpRecord[]): JumpRecord[] {
  return list.slice().sort((a, b) => b.distance - a.distance || b.points - a.points || a.date.localeCompare(b.date));
}

const KEY = 'sj-records';
const MAX = 2000;

export class Records {
  private list: JumpRecord[] = [];
  constructor(private storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      const raw = storage?.getItem(KEY);
      if (raw) this.list = (JSON.parse(raw) as JumpRecord[]).filter((r) => typeof r.distance === 'number');
    } catch {
      this.list = [];
    }
  }

  all(): JumpRecord[] {
    return this.list;
  }

  top(f: RecordFilter, n = 20): JumpRecord[] {
    return rank(this.list.filter((r) => matches(r, f))).slice(0, n);
  }

  best(f: RecordFilter): JumpRecord | null {
    return this.top(f, 1)[0] ?? null;
  }

  /** adds a jump and returns its place within the filter (1 = new record) */
  add(r: JumpRecord, f: RecordFilter): number {
    this.list.push(r);
    if (this.list.length > MAX) this.list = rank(this.list).slice(0, MAX);
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.list));
    } catch {
      /* storage full or unavailable */
    }
    return rank(this.list.filter((x) => matches(x, f))).indexOf(r) + 1;
  }
}

export function localStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
