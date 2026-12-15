// FIS-style points: distance points (K = 60, metre value by hill size) and five judges' style marks,
// the highest and lowest struck out.

import type { JumpResult } from './jump';
import { Rng } from './rng';

export interface Score {
  distancePoints: number;
  judges: number[];
  /** indices of the struck-out marks */
  struck: [number, number];
  stylePoints: number;
  total: number;
  deductions: { label: string; value: number }[];
}

export function scoreJump(res: JumpResult, k: number, pointsPerMeter: number, seed: number, kPoints = 60): Score {
  const deductions: { label: string; value: number }[] = [];
  const add = (label: string, value: number) => {
    if (value > 0.05) deductions.push({ label, value: Math.round(value * 2) / 2 });
  };
  add('wybicie', (1 - res.takeoff.quality) * 2);
  add('lot', Math.min(3, Math.max(0, res.flightError - 2) * 0.15));
  if (res.fall !== 'none') add('upadek', 8);
  else if (res.touch) add('podpórka', 5);
  else if (res.landing === 'twofeet') add('lądowanie na dwie nogi', 2);
  else if (res.landing === 'none') add('lądowanie bez przygotowania', 3.5);
  const base = 20 - deductions.reduce((a, d) => a + d.value, 0);
  const rng = new Rng(seed ^ 0x9e3779b9);
  const judges = Array.from({ length: 5 }, () => {
    const m = base + Math.round(rng.range(-1, 1)) * 0.5;
    return Math.max(0, Math.min(20, Math.round(m * 2) / 2));
  });
  let hi = 0, lo = 0;
  judges.forEach((j, i) => {
    if (j > judges[hi]) hi = i;
    if (j < judges[lo]) lo = i;
  });
  if (hi === lo) lo = (hi + 1) % 5;
  const stylePoints = judges.reduce((a, j, i) => (i === hi || i === lo ? a : a + j), 0);
  const distancePoints = Math.max(0, kPoints + (res.distance - k) * pointsPerMeter);
  return {
    distancePoints,
    judges,
    struck: [hi, lo],
    stylePoints,
    total: Math.round((distancePoints + stylePoints) * 10) / 10,
    deductions,
  };
}
