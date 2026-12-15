import { describe, expect, it } from 'vitest';
import { PARK_CITY, buildHill, distanceOf, DEG } from '../src/sim/hill';
import { designHill, autopilotDistance } from '../src/sim/design';
import { JumpSim, AOA_BALANCE, FORM_TIME, StepInput } from '../src/sim/jump';
import { scoreJump } from '../src/sim/scoring';

const D = designHill(PARK_CITY);
const h = D.hill;

function play(timing: number | null, o: { wind?: number; seed?: number; balance?: boolean; landAt?: number | null } = {}) {
  const sim = new JumpSim(h, { gateS: D.gates[D.defaultGate - 1], wind: o.wind ?? 0, seed: o.seed ?? 3 });
  sim.step({ primary: true });
  let pressed = false;
  const inputs: StepInput[] = [];
  for (let i = 0; i < 240 * 60 && sim.phase !== 'done'; i++) {
    const input: StepInput = {};
    if (sim.phase === 'inrun' && timing !== null && !pressed && (sim.edgeS - sim.s) / sim.v <= timing) {
      input.primary = true;
      pressed = true;
    }
    if (sim.phase === 'flight') {
      if ((o.balance ?? true) && sim.phaseT > FORM_TIME) input.pitch = ((AOA_BALANCE - sim.aoa) * 4) / 240;
      const ground = h.landing.find((p) => p.x >= sim.x)!.z;
      if (o.landAt !== null && !sim.prepKind && sim.phaseT > 0.5 && sim.z - ground < (o.landAt ?? 1.6)) input.primary = true;
    }
    inputs.push(input);
    sim.step(input);
  }
  return { sim, res: sim.result!, inputs };
}

describe('hill', () => {
  it('reproduces the Park City K120 geometry', () => {
    expect(distanceOf(h.K.x, h.K.z)).toBeCloseTo(120, 0);
    expect(distanceOf(h.L.x, h.L.z)).toBeCloseTo(134, 0);
    expect(h.U.z).toBeGreaterThan(-88); // FIS limit for the outrun height
  });

  it('profiles are continuous and smooth', () => {
    for (const prof of [h.inrun, h.landing]) {
      for (let i = 1; i < prof.length; i++) {
        const d = Math.hypot(prof[i].x - prof[i - 1].x, prof[i].z - prof[i - 1].z);
        expect(d).toBeLessThan(1.6);
        expect(Math.abs(prof[i].a - prof[i - 1].a)).toBeLessThan(1.5 * DEG);
      }
    }
    expect(h.inrun[h.inrun.length - 1]).toMatchObject({ x: 0, z: 0 });
  });

  it('the knoll steepens monotonically up to P', () => {
    const knoll = buildHill(PARK_CITY).landing.filter((p) => p.x <= h.P.x);
    for (let i = 1; i < knoll.length; i++) expect(knoll[i].a).toBeGreaterThanOrEqual(knoll[i - 1].a - 1e-9);
  });

  it('gates are 0.40 m apart in height, gate 1 lowest', () => {
    expect(D.gates.length).toBe(20);
    for (let i = 1; i < D.gates.length; i++) expect(D.gates[i - 1] - D.gates[i]).toBeCloseTo(0.4 / Math.sin(35 * DEG), 6);
  });
});

describe('jump physics', () => {
  it('the design jump lands on K and a realistic takeoff speed results', () => {
    expect(autopilotDistance(h, D.v0, 2.0, 30)).toBeCloseTo(120, 0);
    expect(D.v0 * 3.6).toBeGreaterThan(88);
    expect(D.v0 * 3.6).toBeLessThan(97);
  });

  it('a perfect takeoff flies near HS and lands safely', () => {
    const { res } = play(0.03);
    expect(res.takeoff.kind).toBe('perfect');
    expect(res.distance).toBeGreaterThan(125);
    expect(res.distance).toBeLessThan(140);
    expect(res.fall).toBe('none');
    expect(res.flightTime).toBeGreaterThan(4);
    expect(res.flightTime).toBeLessThan(5.5);
  });

  it('no takeoff: the jumper drops off the table and lands short', () => {
    const { res } = play(null);
    expect(res.takeoff.kind).toBe('none');
    expect(res.distance).toBeLessThan(60);
  });

  it('timing matters: early presses fly shorter', () => {
    expect(play(0.15).res.distance).toBeLessThan(play(0.03).res.distance - 5);
  });

  it('headwind helps, tailwind hurts', () => {
    const calm = play(0.03).res.distance;
    expect(play(0.03, { wind: 2 }).res.distance).toBeGreaterThan(calm + 3);
    expect(play(0.03, { wind: -2 }).res.distance).toBeLessThan(calm - 3);
  });

  it('without balancing the jumps are much shorter', () => {
    const med = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const free = med(Array.from({ length: 12 }, (_, i) => play(0.03, { balance: false, seed: 50 + i }).res.distance));
    const held = med(Array.from({ length: 12 }, (_, i) => play(0.03, { seed: 50 + i }).res.distance));
    expect(free).toBeLessThan(held - 8);
  });

  it('preparing the landing early costs distance (it is an air brake, not an autopilot)', () => {
    const late = play(0.03).res.distance;
    expect(play(0.03, { landAt: 3.4 }).res.distance).toBeLessThanOrEqual(late);
  });

  it('no landing preparation at speed is a fall', () => {
    expect(play(0.03, { landAt: null }).res.fall).not.toBe('none');
  });

  it('same seed and inputs replay the same jump', () => {
    const a = play(0.03, { seed: 11, wind: 0.7 });
    const b = new JumpSim(h, { gateS: D.gates[D.defaultGate - 1], wind: 0.7, seed: 11 });
    b.step({ primary: true });
    for (const inp of a.inputs) b.step(inp);
    expect(b.result!.rawDistance).toBe(a.res.rawDistance);
  });
});

describe('landing', () => {
  function land(buttons: { primary?: boolean; secondary?: boolean }[], o: { gate?: number } = {}) {
    const sim = new JumpSim(h, { gateS: D.gates[(o.gate ?? D.defaultGate) - 1], wind: 0, seed: 5 });
    sim.step({ primary: true });
    let pressed = false, k = 0;
    for (let i = 0; i < 240 * 60 && sim.phase !== 'done'; i++) {
      const input: StepInput = {};
      if (sim.phase === 'inrun' && !pressed && (sim.edgeS - sim.s) / sim.v <= 0.03) {
        input.primary = true;
        pressed = true;
      }
      if (sim.phase === 'flight') {
        if (sim.phaseT > FORM_TIME) input.pitch = ((AOA_BALANCE - sim.aoa) * 4) / 240;
        const ground = h.landing.find((p) => p.x >= sim.x)!.z;
        if (k < buttons.length && sim.phaseT > 0.5 && sim.z - ground < 1.8 - k * 0.2) Object.assign(input, buttons[k++]);
      }
      sim.step(input);
    }
    return sim.result!;
  }

  it('both buttons together give a two-foot landing', () => {
    expect(land([{ primary: true, secondary: true }]).landing).toBe('twofeet');
  });

  it('right button after the left switches to two feet', () => {
    expect(land([{ primary: true }, { secondary: true }]).landing).toBe('twofeet');
  });

  it('a too-hard telemark ends on two feet instead of a fall, far beyond HS it is a fall', () => {
    const near = land([{ primary: true }], { gate: 14 });
    expect(near.fall).toBe('none');
    const far = land([{ primary: true }], { gate: 20 });
    expect(far.distance).toBeGreaterThan(h.spec.hs + 5);
    expect(far.fall).toBe('hard');
  });
});

describe('scoring', () => {
  it('flying hills: K = 120 points, 1.2 per metre', () => {
    const { res } = play(0.03);
    expect(scoreJump({ ...res, distance: 235 }, 225, 1.2, 1, 120).distancePoints).toBe(132);
  });

  it('K = 60 distance points, three middle style marks', () => {
    const { res } = play(0.03);
    const sc = scoreJump({ ...res, distance: 120 }, 120, 1.8, 1);
    expect(sc.distancePoints).toBe(60);
    expect(sc.judges).toHaveLength(5);
    expect(sc.stylePoints).toBeLessThanOrEqual(60);
    expect(sc.stylePoints).toBeGreaterThan(50);
  });
});
