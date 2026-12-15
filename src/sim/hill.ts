// Hill geometry: inrun + landing profile in the vertical plane of the hill axis.
// Coordinates: x forward (downhill), z up, origin at the takeoff edge T.
// Profile shapes follow the FIS Jumping Hills Construction Norm 2018:
// inrun = straight (gamma) + clothoid-like transition (curvature 0 -> 1/r1) + straight table (alpha);
// knoll = cubic parabola; landing area P-L = circular arc rL; transition L-U = curvature ramp to 1/r2.

export const DEG = Math.PI / 180;

export interface PPoint {
  x: number;
  z: number;
  /** slope angle, positive when the profile descends (rad) */
  a: number;
  /** curvature, positive when concave up (1/m) */
  k: number;
  /** arc length along the profile from its first point (m) */
  s: number;
}

/** Full landing + inrun description; either measured (a real hill) or derived from the norm. */
export interface HillSpec {
  name: string;
  /** construction point distance (m) */
  w: number;
  hs: number;
  /** table angle, inrun angle (deg) */
  alpha: number;
  gamma: number;
  /** landing angles at K, P, L (deg) */
  beta: number;
  betaP: number;
  betaL: number;
  /** K point: height below T and horizontal distance (m) */
  h: number;
  n: number;
  rL: number;
  /** arc lengths P-K and K-L (m) */
  l1: number;
  l2: number;
  r1: number;
  r2: number;
  /** table length, table height above the knoll base (m) */
  t: number;
  s: number;
  pointsPerMeter: number;
  /** points for a jump to K: 60, on flying hills 120 */
  kPoints?: number;
  /** friction angle of the inrun track (deg): 1 ice/ceramic, 3 snow */
  inrunFrictionDeg: number;
}

export interface Hill {
  spec: HillSpec;
  /** inrun profile, index 0 = top, last = takeoff edge T (0,0) */
  inrun: PPoint[];
  /** landing profile, index 0 = knoll base (0, -s) */
  landing: PPoint[];
  K: PPoint;
  P: PPoint;
  L: PPoint;
  U: PPoint;
  /** s on the inrun where the table starts (E2) and where the transition starts (E1) */
  sE2: number;
  sE1: number;
  /** end of the landing profile used as the outrun stop zone */
  outrunEndS: number;
}

/**
 * Park City (Utah Olympic Park) K120 / HS134 — the hill from W. Mueller, "The physics of ski jumping",
 * Fig. 8 (alpha, beta, betaP, betaL, gamma, h, n, r1, r2, rL, l1, l2, t, s). betaL printed as 37.77 is a
 * typo: rL and l2 give 35 - 13.90/356.5 rad = 32.77 deg.
 */
export const PARK_CITY: HillSpec = {
  name: 'Park City K120',
  w: 120,
  hs: 134,
  alpha: 10.5,
  gamma: 35,
  beta: 35,
  betaP: 38,
  betaL: 32.77,
  h: 59.52,
  n: 103.51,
  rL: 356.5,
  l1: 18.67,
  l2: 13.9,
  r1: 93,
  r2: 105,
  t: 6.7,
  s: 3,
  pointsPerMeter: 1.8,
  inrunFrictionDeg: 1,
};

/** Official distance of a point on the landing profile (FIS norm approximation). */
export function distanceOf(x: number, z: number): number {
  return 1.005 * Math.hypot(x, z);
}

function withArcLength(pts: Omit<PPoint, 's'>[]): PPoint[] {
  let s = 0;
  return pts.map((p, i) => {
    if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    return { ...p, s };
  });
}

/**
 * Builds the profile. `inrunStraight` is the length of the straight part above E1; the caller trims it
 * once the gates are known (see design.ts).
 */
export function buildHill(spec: HillSpec, inrunStraight = 160): Hill {
  const alpha = spec.alpha * DEG;
  const gamma = spec.gamma * DEG;
  const beta = spec.beta * DEG;
  const betaP = spec.betaP * DEG;
  const betaL = spec.betaL * DEG;
  const beta0 = betaP / 6;
  const K0 = { x: spec.n, z: -spec.h };
  const rL = spec.rL;

  // circular landing area, parametrised by arc length sigma from K (positive downhill)
  const circ = (sig: number) => {
    const a = beta - sig / rL;
    return {
      x: K0.x + rL * (Math.sin(beta) - Math.sin(a)),
      z: K0.z + rL * (Math.cos(beta) - Math.cos(a)),
      a,
      k: 1 / rL,
    };
  };
  const Pp = circ(-spec.l1);
  const land: Omit<PPoint, 's'>[] = [];

  // knoll: cubic Hermite in x from the base (0,-s), angle beta0, to P, angle betaP
  const z0 = -spec.s, m0 = -Math.tan(beta0), z1 = Pp.z, m1 = -Math.tan(betaP), hx = Pp.x;
  const nK = Math.max(40, Math.round(hx / 0.75));
  for (let i = 0; i < nK; i++) {
    const t = i / nK, t2 = t * t, t3 = t2 * t;
    const z = (2 * t3 - 3 * t2 + 1) * z0 + (t3 - 2 * t2 + t) * hx * m0 + (-2 * t3 + 3 * t2) * z1 + (t3 - t2) * hx * m1;
    const dz = ((6 * t2 - 6 * t) * z0 + (3 * t2 - 4 * t + 1) * hx * m0 + (-6 * t2 + 6 * t) * z1 + (3 * t2 - 2 * t) * hx * m1) / hx;
    const d2 = ((12 * t - 6) * z0 + (6 * t - 4) * hx * m0 + (-12 * t + 6) * z1 + (6 * t - 2) * hx * m1) / (hx * hx);
    land.push({ x: t * hx, z, a: Math.atan(-dz), k: d2 / Math.pow(1 + dz * dz, 1.5) });
  }
  // landing area P..L
  const arcLen = spec.l1 + spec.l2;
  const nC = Math.max(20, Math.round(arcLen / 0.75));
  for (let i = 0; i <= nC; i++) land.push(circ(-spec.l1 + (i / nC) * arcLen));
  const Lp = land[land.length - 1];

  // transition L..U: curvature ramps linearly from 1/r2L to 1/r2, angle betaL -> 0
  const r2L = Math.min(rL, 1.25 * spec.r2);
  const k1 = 1 / r2L, k2 = 1 / spec.r2;
  const S = (2 * betaL) / (k1 + k2);
  const nT = Math.max(40, Math.round(S / 0.75));
  const ds = S / nT;
  let x = Lp.x, z = Lp.z;
  const angAt = (u: number) => betaL - (k1 * u + ((k2 - k1) * u * u) / (2 * S));
  for (let i = 1; i <= nT; i++) {
    const am = angAt((i - 0.5) * ds);
    x += Math.cos(am) * ds;
    z -= Math.sin(am) * ds;
    land.push({ x, z, a: angAt(i * ds), k: k1 + ((k2 - k1) * i) / nT });
  }
  // outrun: flat, then a gentle counter slope
  const flat = 90, counter = 40, counterA = -6 * DEG;
  for (let u = 1; u <= flat; u += 1) land.push({ x: x + u, z, a: 0, k: 0 });
  x += flat;
  for (let u = 1; u <= counter; u += 1) {
    const ca = counterA * Math.min(1, u / 20);
    x += Math.cos(ca);
    z -= Math.sin(ca);
    land.push({ x, z, a: ca, k: u <= 20 ? -counterA / 20 : 0 });
  }

  const landing = withArcLength(land);

  // inrun, built backwards from T
  const back: Omit<PPoint, 's'>[] = [{ x: 0, z: 0, a: alpha, k: 0 }];
  x = 0;
  z = 0;
  const step = 0.5;
  for (let u = step; u <= spec.t + 1e-9; u += step) {
    x -= Math.cos(alpha) * step;
    z += Math.sin(alpha) * step;
    back.push({ x, z, a: alpha, k: 0 });
  }
  const iE2 = back.length - 1;
  const kr1 = 1 / spec.r1;
  const S1 = (2 * (gamma - alpha)) / kr1;
  const nS1 = Math.round(S1 / step);
  const h1 = S1 / nS1;
  const angBack = (u: number) => alpha + (u - (u * u) / (2 * S1)) * kr1;
  for (let i = 1; i <= nS1; i++) {
    const am = angBack((i - 0.5) * h1);
    x -= Math.cos(am) * h1;
    z += Math.sin(am) * h1;
    back.push({ x, z, a: angBack(i * h1), k: kr1 * (1 - i / nS1) });
  }
  const iE1 = back.length - 1;
  for (let u = step; u <= inrunStraight + 1e-9; u += step) {
    x -= Math.cos(gamma) * step;
    z += Math.sin(gamma) * step;
    back.push({ x, z, a: gamma, k: 0 });
  }
  const nIn = back.length;
  const inrun = withArcLength(back.reverse());
  const sE2 = inrun[nIn - 1 - iE2].s;
  const sE1 = inrun[nIn - 1 - iE1].s;

  const find = (px: number) => landing.reduce((b, p) => (Math.abs(p.x - px) < Math.abs(b.x - px) ? p : b));
  return {
    spec,
    inrun,
    landing,
    K: find(K0.x),
    P: find(Pp.x),
    L: find(Lp.x),
    U: landing[land.length - flat - counter - 1],
    sE2,
    sE1,
    outrunEndS: landing[landing.length - 1].s,
  };
}

/** Cuts the inrun so it starts `sTop` metres below its current top; returns the new hill. */
export function trimInrun(hill: Hill, sTop: number): Hill {
  const kept = hill.inrun.filter((p) => p.s >= sTop);
  const off = kept[0].s;
  return {
    ...hill,
    inrun: kept.map((p) => ({ ...p, s: p.s - off })),
    sE2: hill.sE2 - off,
    sE1: hill.sE1 - off,
  };
}

function lerpPoint(a: PPoint, b: PPoint, f: number): PPoint {
  return {
    x: a.x + (b.x - a.x) * f,
    z: a.z + (b.z - a.z) * f,
    a: a.a + (b.a - a.a) * f,
    k: a.k + (b.k - a.k) * f,
    s: a.s + (b.s - a.s) * f,
  };
}

/** Point on a profile at arc length s (clamped). */
export function atS(profile: PPoint[], s: number): PPoint {
  if (s <= profile[0].s) return profile[0];
  const last = profile[profile.length - 1];
  if (s >= last.s) return last;
  let lo = 0, hi = profile.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (profile[m].s <= s) lo = m;
    else hi = m;
  }
  return lerpPoint(profile[lo], profile[hi], (s - profile[lo].s) / (profile[hi].s - profile[lo].s));
}

/** Landing profile point below/above x. For x < 0 returns the knoll base level (vertical drop under T). */
export function landingAtX(hill: Hill, x: number): PPoint {
  const L = hill.landing;
  if (x <= 0) return { ...L[0], x };
  if (x >= L[L.length - 1].x) return L[L.length - 1];
  let lo = 0, hi = L.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (L[m].x <= x) lo = m;
    else hi = m;
  }
  return lerpPoint(L[lo], L[hi], (x - L[lo].x) / (L[hi].x - L[lo].x));
}

/** Point on the landing profile at a given official distance (for line markings). */
export function landingAtDistance(hill: Hill, d: number): PPoint | null {
  const L = hill.landing;
  for (let i = 1; i < L.length; i++) {
    const d0 = distanceOf(L[i - 1].x, L[i - 1].z), d1 = distanceOf(L[i].x, L[i].z);
    if (d1 >= d && d0 < d) return lerpPoint(L[i - 1], L[i], (d - d0) / (d1 - d0));
  }
  return null;
}

/**
 * A fictional hill derived from the FIS Jumping Hills Construction Norm 2018: from the K point
 * distance w and the steepness h/n (default: middle of the allowed band) follow the table angle,
 * landing angles, K/P/L points, HS = w / 0.9, and the radii from the centrifugal limits.
 * Rules the norm only describes in words (beta, rL) are set as validated on Park City K120.
 */
export function specFromNorm(name: string, w: number, opts: { hn?: number; gamma?: number; alpha?: number; hs?: number } = {}): HillSpec {
  const G = 9.81;
  const hs = opts.hs ?? Math.round(w / 0.9);
  const hnLo = w / 800 + 0.4, hnHi = w / 1000 + 0.48;
  const hn = opts.hn ?? (hnLo + hnHi) / 2;
  const v0e = 19.2 + 0.053 * w;
  const c = w / 1.005, th = Math.atan(hn);
  const n = c * Math.cos(th), h = c * Math.sin(th);
  const beta = Math.min(th / DEG + 5.5, 35.5);
  const betaP = Math.min(beta + 2, 37);
  const betaL = beta - 2.2;
  const b = beta * DEG, bl = betaL * DEG;
  // rL such that the point of the arc where the slope is betaL lies at the distance HS
  const distL = (rL: number) => {
    const x = n + rL * (Math.sin(b) - Math.sin(bl)), z = -h + rL * (Math.cos(b) - Math.cos(bl));
    return distanceOf(x, z);
  };
  let lo = 20, hi = 5000;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (distL(m) < hs) lo = m;
    else hi = m;
  }
  const rL = (lo + hi) / 2;
  return {
    name,
    w,
    hs,
    alpha: opts.alpha ?? w / 30 + 7.4,
    gamma: opts.gamma ?? (w >= 90 ? 35 : 33),
    beta,
    betaP,
    betaL,
    h,
    n,
    rL,
    l1: (betaP - beta) * DEG * rL,
    l2: (beta - betaL) * DEG * rL,
    r1: (v0e * v0e) / (0.7 * G),
    r2: ((v0e + 3) * (v0e + 3)) / (0.8 * G),
    t: 0.25 * v0e,
    s: 0.02 * w + 0.6,
    // FIS metre value: 2.0 on normal hills, 1.8 on large hills (HS 110+), 1.2 on flying hills (HS 185+)
    pointsPerMeter: hs >= 185 ? 1.2 : hs >= 110 ? 1.8 : 2.0,
    kPoints: hs >= 185 ? 120 : 60,
    inrunFrictionDeg: 1,
  };
}
