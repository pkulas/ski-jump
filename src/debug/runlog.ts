// Debug recorder: one file per jump with every rendered frame (jumper, camera, mouse) and every sim
// step's input, so a run can be inspected and replayed headlessly (tools/replay.ts).
// In dev the Vite server writes it to logs/run-*.json; elsewhere it is kept for download (key L).

import type { StepInput } from '../sim/jump';

export interface FrameRec {
  /** wall time since the run started (ms) */
  ms: number;
  /** frame time (ms) */
  dt: number;
  step: number;
  phase: string;
  phaseT: number;
  /** jumper world position (x, y = height, z = lateral) and angles (deg) */
  pos: [number, number, number];
  skiAngle: number;
  aoa: number | null;
  speed: number;
  s: number;
  /** mouse movement this frame (px), and buttons/keys seen */
  mouse: [number, number];
  pitch: number;
  input: string[];
  cam: [number, number, number];
  look: [number, number, number];
  extra?: Record<string, number | string | null>;
}

export interface RunLog {
  version: 1;
  started: string;
  hill: string;
  hillId?: string;
  seed: number;
  wind: number;
  gate: number;
  gateS: number;
  mouseSens: number;
  userAgent: string;
  /** sparse sim inputs: [stepIndex, primary, secondary, pitch] */
  steps: [number, 0 | 1, 0 | 1, number][];
  frames: FrameRec[];
  events: { ms: number; step: number; text: string }[];
  result: unknown;
  score: unknown;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export class RunLogger {
  log: RunLog | null = null;
  private t0 = 0;
  private stepIdx = 0;
  private saved = false;
  last: RunLog | null = null;

  start(meta: Pick<RunLog, 'hill' | 'hillId' | 'seed' | 'wind' | 'gate' | 'gateS' | 'mouseSens'>) {
    this.finish();
    this.t0 = performance.now();
    this.stepIdx = 0;
    this.saved = false;
    this.log = {
      version: 1,
      started: new Date().toISOString(),
      ...meta,
      userAgent: navigator.userAgent,
      steps: [],
      frames: [],
      events: [],
      result: null,
      score: null,
    };
  }

  step(input: StepInput) {
    if (this.log && (input.primary || input.secondary || input.pitch)) {
      this.log.steps.push([this.stepIdx, input.primary ? 1 : 0, input.secondary ? 1 : 0, input.pitch ?? 0]);
    }
    this.stepIdx++;
  }

  frame(f: Omit<FrameRec, 'ms' | 'step'>) {
    if (!this.log) return;
    this.log.frames.push({
      ...f,
      ms: Math.round(performance.now() - this.t0),
      step: this.stepIdx,
      dt: r3(f.dt),
      phaseT: r3(f.phaseT),
      pos: f.pos.map(r3) as FrameRec['pos'],
      skiAngle: r3(f.skiAngle),
      aoa: f.aoa === null ? null : r3(f.aoa),
      speed: r3(f.speed),
      s: r3(f.s),
      pitch: r3(f.pitch),
      cam: f.cam.map(r3) as FrameRec['cam'],
      look: f.look.map(r3) as FrameRec['look'],
    });
  }

  event(text: string) {
    if (this.log) this.log.events.push({ ms: Math.round(performance.now() - this.t0), step: this.stepIdx, text });
  }

  setResult(result: unknown, score: unknown) {
    if (!this.log) return;
    this.log.result = result;
    this.log.score = score;
    this.save();
  }

  /** save the current run (also called when a run is abandoned) */
  finish() {
    if (this.log && this.log.frames.length > 10) this.save();
    this.log = null;
  }

  private save() {
    if (!this.log || this.saved) return;
    this.saved = true;
    this.last = this.log;
    if (import.meta.env.DEV) {
      fetch('/__runlog', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(this.log) }).catch(() => {});
    }
  }

  /** download the last run as a file (works without the dev server) */
  download() {
    const log = this.last ?? this.log;
    if (!log) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(log)], { type: 'application/json' }));
    a.download = `run-${log.started.replace(/[:.]/g, '-')}.json`;
    a.click();
  }
}
