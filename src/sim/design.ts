// Hill set-up derived by simulation, as the FIS norm does with its JUMP program:
// the design takeoff speed v0 (a standard jump lands on K in calm air), the start gates
// (height step <= 0.40 m), and the inrun trimmed above the highest gate.

import { DEG, Hill, HillSpec, buildHill, distanceOf, landingAtX, trimInrun } from './hill';
import { DT, FORM_TIME, JumpSim, flightStep } from './jump';

/** The standard ("design") jump: moderate takeoff, steady angle of attack. */
export const DESIGN_VP = 2.0;
export const DESIGN_AOA = 30;

export interface DesignedHill {
  hill: Hill;
  v0: number;
  /** inrun arc length of each gate; index 0 = gate 1 (lowest) */
  gates: number[];
  defaultGate: number;
}

/** Distance of an autopilot jump that holds a fixed angle of attack. */
export function autopilotDistance(hill: Hill, v0: number, vp: number, aoaHold: number, wind = 0): number {
  const alpha = hill.spec.alpha * DEG;
  const b = {
    x: 0,
    z: 0,
    vx: v0 * Math.cos(alpha) + vp * Math.sin(alpha),
    vz: -v0 * Math.sin(alpha) + vp * Math.cos(alpha),
  };
  const aoaStart = -hill.spec.alpha + Math.atan2(-b.vz, b.vx) / DEG;
  for (let t = 0; t < 12; t += DT) {
    const f = Math.min(1, t / FORM_TIME);
    const sm = f * f * (3 - 2 * f);
    flightStep(b, DT, wind, aoaStart + (aoaHold - aoaStart) * sm, f, 0);
    if (b.x > 0 && b.z <= landingAtX(hill, b.x).z) return distanceOf(b.x, b.z);
  }
  return Infinity;
}

export function solveDesignV0(hill: Hill): number {
  let lo = 15, hi = 40;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (autopilotDistance(hill, m, DESIGN_VP, DESIGN_AOA) < hill.spec.w) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** Speed at the takeoff edge when starting from rest at inrun arc length s (no takeoff press). */
export function takeoffSpeed(hill: Hill, s: number, wind = 0): number {
  const sim = new JumpSim(hill, { gateS: s, wind, seed: 1 });
  sim.step({ primary: true });
  while (sim.phase === 'inrun') sim.step();
  return sim.takeoff!.speed;
}

export function designHill(spec: HillSpec, gateCount = 20, defaultGate = 10): DesignedHill {
  const full = buildHill(spec);
  const v0 = solveDesignV0(full);
  // start position that reaches v0
  let lo = 0, hi = full.sE1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (takeoffSpeed(full, m) > v0) lo = m;
    else hi = m;
  }
  const sDefault = (lo + hi) / 2;
  const step = 0.4 / Math.sin(spec.gamma * DEG);
  const sTop = sDefault - (gateCount - defaultGate) * step;
  if (sTop < 6) throw new Error('inrun too short for the gates');
  const trimAt = sTop - 6;
  const hill = trimInrun(full, trimAt);
  const gates = Array.from({ length: gateCount }, (_, i) => sDefault - (i + 1 - defaultGate) * step - trimAt);
  return { hill, v0, gates, defaultGate };
}
