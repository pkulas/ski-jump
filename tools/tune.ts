// Multi-seed playability check: no input vs a human-like controller (reaction delay, limited gain).
import { PARK_CITY } from '../src/sim/hill';
import { designHill } from '../src/sim/design';
import { JumpSim, AOA_BALANCE, FORM_TIME } from '../src/sim/jump';

const D = designHill(PARK_CITY);
const h = D.hill;
function run(seed: number, gain: number, delay: number) {
  const sim = new JumpSim(h, { gateS: D.gates[D.defaultGate - 1], wind: 0, seed });
  sim.step({ primary: true });
  let pressed = false;
  const hist: number[] = [];
  while (sim.phase !== 'done' && sim.t < 60) {
    const inp: { primary?: boolean; pitch?: number } = {};
    if (sim.phase === 'inrun' && !pressed && (sim.edgeS - sim.s) / sim.v <= 0.03) { inp.primary = true; pressed = true; }
    if (sim.phase === 'flight') {
      hist.push(sim.aoa);
      const seen = hist[Math.max(0, hist.length - 1 - Math.round(delay * 240))];
      if (gain && sim.phaseT > FORM_TIME) inp.pitch = ((AOA_BALANCE - seen) * gain) / 240;
      const g = h.landing.find((p) => p.x >= sim.x)!.z;
      if (!sim.prepKind && sim.phaseT > 0.5 && sim.z - g < 1.6) inp.primary = true;
    }
    sim.step(inp);
  }
  return sim.result!;
}
const K = process.argv[2] ?? '';
for (const [label, gain, delay] of [['no input', 0, 0], ['human 0.25s g2', 2, 0.25], ['human 0.35s g1.5', 1.5, 0.35], ['bot', 4, 0]] as const) {
  const rs = Array.from({ length: 20 }, (_, i) => run(100 + i, gain, delay));
  const d = rs.map((r) => r.distance).sort((a, b) => a - b);
  const falls = rs.filter((r) => r.fall !== 'none').length;
  console.log(`${K} ${label.padEnd(18)} median ${d[10]} min ${d[0]} max ${d[19]} falls ${falls}/20 err ${(rs.reduce((a, r) => a + r.flightError, 0) / 20).toFixed(1)}`);
}
