// Headless checks: hill geometry, design speed, and a bot that plays a full jump.
import { PARK_CITY, distanceOf } from '../src/sim/hill';
import { designHill, autopilotDistance } from '../src/sim/design';
import { JumpSim, AOA_BALANCE, FORM_TIME } from '../src/sim/jump';

const r = (x: number, d = 1) => x.toFixed(d);
const D = designHill(PARK_CITY);
const h = D.hill;
console.log(`${h.spec.name}: v0 ${r(D.v0 * 3.6)} km/h, gates ${D.gates.length}, inrun ${r(h.inrun[h.inrun.length - 1].s)} m`);
for (const [n, p] of Object.entries({ P: h.P, K: h.K, L: h.L, U: h.U })) console.log(`  ${n}: x ${r(p.x)} z ${r(p.z)} dist ${r(distanceOf(p.x, p.z))} angle ${r((p.a * 180) / Math.PI)}`);
console.log('  autopilot 2.8/29:', r(autopilotDistance(h, D.v0, 2.8, 29)));

export function botJump(timingBefore: number, opts: { gate?: number; wind?: number; seed?: number; react?: number; land?: number | null; kind?: 'telemark' | 'twofeet' }) {
  const sim = new JumpSim(h, { gateS: D.gates[(opts.gate ?? D.defaultGate) - 1], wind: opts.wind ?? 0, seed: opts.seed ?? 7 });
  sim.step({ primary: true });
  let pressed = false;
  let guard = 0;
  while (sim.phase !== 'done' && guard++ < 240 * 60) {
    const input: { primary?: boolean; secondary?: boolean; pitch?: number } = {};
    if (sim.phase === 'inrun' && !pressed && (sim.edgeS - sim.s) / Math.max(sim.v, 1) <= timingBefore) {
      input.primary = true;
      pressed = true;
    }
    if (sim.phase === 'flight') {
      if (sim.phaseT > FORM_TIME) input.pitch = (AOA_BALANCE - sim.aoa) * (opts.react ?? 4) * (1 / 240);
      // land when the ground is close
      const above = sim.z - (h.landing.find((p) => p.x >= sim.x)?.z ?? -999);
      if (opts.land !== null && !sim.prepKind && sim.phaseT > 0.5 && above < (opts.land ?? 1.6)) {
        if (opts.kind === 'twofeet') input.secondary = true;
        else input.primary = true;
      }
    }
    sim.step(input);
  }
  return sim.result!;
}

for (const tb of [0.03, 0.15, 0.3, 0.5, -1]) {
  const res = botJump(tb, {});
  console.log(`timing ${tb}: ${res.takeoff.kind} q${r(res.takeoff.quality, 2)} -> ${res.distance} m, ${res.landing}, fall ${res.fall}, eLH ${r(res.eLH, 2)}, t ${r(res.flightTime, 2)}, err ${r(res.flightError)}, v ${r(res.landingSpeed * 3.6)}`);
}
for (const wind of [-2, -1, 1, 2]) console.log(`wind ${wind}:`, botJump(0.03, { wind }).distance);
for (const gate of [5, 15, 20]) console.log(`gate ${gate}:`, botJump(0.03, { gate }).distance);
console.log('no balance input:', (() => { const x = botJump(0.03, { react: 0 }); return `${x.distance} ${x.fall}`; })());
console.log('no landing:', (() => { const x = botJump(0.03, { land: null }); return `${x.distance} ${x.fall}`; })());
console.log('two feet:', (() => { const x = botJump(0.03, { kind: 'twofeet' }); return `${x.distance} ${x.fall} ${x.landing}`; })());
console.log('early prep (6 m):', (() => { const x = botJump(0.03, { land: 6 }); return `${x.distance} ${x.fall} ${x.landing}`; })());
