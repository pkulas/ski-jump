// Training settings, kept in the browser between sessions.

export type WindMode = 'random' | 'calm' | 'fixed';

export interface Settings {
  hill: string;
  windMode: WindMode;
  /** for windMode 'fixed' (m/s, + = headwind) */
  windValue: number;
  /** chosen gate per hill id */
  gates: Record<string, number>;
  zoom: number;
  invertMouse: boolean;
}

const KEY = 'sj-settings';

export const DEFAULTS: Settings = { hill: 'park-city', windMode: 'random', windValue: 0, gates: {}, zoom: 1, invertMouse: false };

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  const s = store();
  const out: Settings = { ...DEFAULTS, gates: {} };
  try {
    const raw = s?.getItem(KEY);
    if (raw) Object.assign(out, JSON.parse(raw));
    else if (s) {
      // settings from before the menu existed
      const g = Number(s.getItem('sj-gate'));
      if (Number.isInteger(g) && g >= 1) out.gates['park-city'] = g;
      const z = Number(s.getItem('sj-zoom'));
      if (z > 0) out.zoom = z;
      out.invertMouse = s.getItem('sj-invert') === '1';
    }
  } catch {
    /* corrupt settings: defaults */
  }
  if (!['random', 'calm', 'fixed'].includes(out.windMode)) out.windMode = 'random';
  out.windValue = Math.max(-3, Math.min(3, Number(out.windValue) || 0));
  return out;
}

export function saveSettings(st: Settings) {
  try {
    store()?.setItem(KEY, JSON.stringify(st));
  } catch {
    /* storage unavailable */
  }
}

export function recordsStorage(): Storage | null {
  return store();
}
