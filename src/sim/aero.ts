// Aerodynamics of the jumper in flight.
// Lift and drag areas L = cl*A, D = cd*A (m^2) as functions of the angle of attack of the skis (deg):
// wind-tunnel fits from W. Mueller, "The physics of ski jumping", Fig. 5a
// (body-to-ski angle 9.5 deg, hip angle 160 deg, ski V opening 35 deg).

export const G = 9.81;
/** air density (kg/m^3) and jumper + equipment mass (kg); the mass is the same for every jumper */
export const RHO = 1.15;
export const MASS = 65;

const LC = [-0.43903, 0.060743, -7.192e-4];
const DC = [-0.032061, 0.01232, 2.283e-4];

// The fits were measured around 30-40 deg. Below ~8 deg the lift polynomial goes negative, so under
// 10 deg lift falls linearly to zero, and drag never drops under a body's minimum of 0.12 m^2.
const L10 = LC[0] + LC[1] * 10 + LC[2] * 100;

export function liftArea(aoaDeg: number): number {
  const a = Math.min(70, aoaDeg);
  if (a < 10) return Math.max(-0.1, (L10 * a) / 10);
  return LC[0] + LC[1] * a + LC[2] * a * a;
}

export function dragArea(aoaDeg: number): number {
  const a = Math.max(-20, Math.min(70, aoaDeg));
  return Math.max(0.12, DC[0] + DC[1] * a + DC[2] * a * a);
}

/** Crouched inrun position drag area (m^2), and the area after standing up too early. */
export const INRUN_DRAG = 0.2;
export const INRUN_DRAG_UP = 0.45;
