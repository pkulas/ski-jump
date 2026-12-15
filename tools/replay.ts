// Replays a saved run log headlessly and checks it matches; prints a flight summary.
// Usage: npm run replay -- logs/run-....json   (no argument: the newest log)
import fs from 'node:fs';
import path from 'node:path';
import { HILLS } from '../src/sim/hills';
import { designHill } from '../src/sim/design';
import { JumpSim } from '../src/sim/jump';
import type { RunLog } from '../src/debug/runlog';

const dir = path.resolve('logs');
const file = process.argv[2] ?? path.join(dir, fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().pop()!);
const log = JSON.parse(fs.readFileSync(file, 'utf8')) as RunLog;
const hd = HILLS.find((h) => h.id === log.hillId) ?? HILLS.find((h) => h.spec.name === log.hill) ?? HILLS[0];
const D = designHill(hd.spec);
const sim = new JumpSim(D.hill, { gateS: log.gateS, wind: log.wind, seed: log.seed });
const byStep = new Map(log.steps.map((s) => [s[0], s]));
const last = log.frames.length ? log.frames[log.frames.length - 1].step : 0;
for (let i = 0; i < last + 240 * 5 && sim.phase !== 'done'; i++) {
  const s = byStep.get(i);
  sim.step(s ? { primary: !!s[1], secondary: !!s[2], pitch: s[3] } : {});
}
const orig = log.result as { distance?: number; fall?: string } | null;
console.log(path.basename(file));
console.log(`  seed ${log.seed}, wind ${log.wind}, gate ${log.gate}, frames ${log.frames.length}, events: ${log.events.map((e) => e.text).join(' / ')}`);
console.log(`  logged result: ${orig?.distance ?? '-'} m, fall ${orig?.fall ?? '-'}`);
console.log(`  replayed:      ${sim.result?.distance ?? '-'} m, fall ${sim.result?.fall ?? '-'}`);
const fl = log.frames.filter((f) => f.phase === 'flight');
if (fl.length) {
  const mx = fl.reduce((a, f) => a + Math.abs(f.mouse[0]), 0), my = fl.reduce((a, f) => a + Math.abs(f.mouse[1]), 0);
  console.log(`  flight: ${fl.length} frames, mouse |dx| ${mx} px, |dy| ${my} px, pointer lock ${fl.some((f) => f.extra?.locked) ? 'on' : 'off'}`);
  for (let i = 0; i < fl.length; i += Math.max(1, Math.round(fl.length / 16))) {
    const f = fl[i];
    console.log(`  t ${f.phaseT.toFixed(2).padStart(5)}  aoa ${String(f.aoa?.toFixed(1)).padStart(6)}  x ${f.pos[0].toFixed(1).padStart(6)}  h ${f.pos[1].toFixed(1).padStart(6)}  mouse ${f.mouse.join(',')}`);
  }
}
const slow = log.frames.filter((f) => f.dt > 40);
if (slow.length) console.log(`  slow frames (>40 ms): ${slow.length}, at ms ${slow.slice(0, 8).map((f) => f.ms).join(', ')}`);
