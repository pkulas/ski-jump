// One ski jump, simulated in the vertical plane of the hill axis with a fixed time step.
// Phases: gate (waiting) -> inrun (automatic, player only times the takeoff) -> flight (player balances
// the angle of attack with the mouse) -> outrun (slide to a stop; fall animation if crashed) -> done.

import { DEG, Hill, atS, distanceOf, landingAtX } from './hill';
import { G, MASS, RHO, INRUN_DRAG, INRUN_DRAG_UP, dragArea, liftArea } from './aero';
import { Rng } from './rng';

export const DT = 1 / 240;

/** Wind blows along the landing slope, tilted this much upward (Mueller simulates gusts from below the slope). */
const WIND_TILT = 15 * DEG;
const WC = Math.cos(WIND_TILT), WS = Math.sin(WIND_TILT);

/** Perpendicular takeoff velocity of a perfect jump (m/s). */
export const VP_MAX = 2.8;
/** Angle of attack where the flight is balanced (unstable equilibrium) and near-optimal. */
export const AOA_BALANCE = 29;
/** Divergence rate of the angle of attack away from the balance point (1/s). */
const K_UNSTABLE = 0.85;
/** Time to open into the V flight position after leaving the table (s). */
export const FORM_TIME = 0.45;
/** Takeoff press this close before the edge (s) counts as perfect. */
export const PERFECT_WINDOW = 0.08;
/** A telemark needs this much preparation before touchdown (s); later it becomes a two-foot landing. */
const TELEMARK_PREP = 0.12;
/** Equivalent landing height (m) up to which a telemark holds, and beyond which any landing is a fall. */
const TELEMARK_MAX_ELH = 1.5;
/** Above this a landing is saved only with a hand in the snow (big deduction); above the last, a fall. */
const TWOFEET_MAX_ELH = 2.2;
const LANDING_MAX_ELH = 2.8;
/** Time constant of the body following the mouse (s). */
const PITCH_LAG = 0.09;
/** Landing preparation ramp (s). */
const PREP_TIME = 0.3;
/** Angle of attack the landing posture drifts to (deg). */
const PREP_AOA = 48;

export type Phase = 'gate' | 'inrun' | 'flight' | 'outrun' | 'done';
export type LandingKind = 'telemark' | 'twofeet';

export interface StepInput {
  /** primary button pressed this step: start at the gate, take off on the inrun, telemark in flight */
  primary?: boolean;
  /** secondary button pressed this step: two-foot landing */
  secondary?: boolean;
  /** pitch command this step (deg of angle of attack); positive = lean back */
  pitch?: number;
}

export type TakeoffKind = 'perfect' | 'early' | 'late' | 'none';

export interface Takeoff {
  kind: TakeoffKind;
  /** 0..1 */
  quality: number;
  /** seconds before (+) or after (-) the edge the button was pressed */
  timing: number;
  vp: number;
  speed: number;
}

export type FallCause = 'none' | 'backward' | 'forward' | 'hard' | 'late' | 'nolanding';

export interface JumpResult {
  distance: number;
  /** exact distance before rounding */
  rawDistance: number;
  landing: LandingKind | 'none';
  /** saved the landing with a hand in the snow */
  touch: boolean;
  fall: FallCause;
  eLH: number;
  landingSpeed: number;
  takeoff: Takeoff;
  /** mean |aoa - balance| during the flight after opening (deg) */
  flightError: number;
  flightTime: number;
  maxHeight: number;
}

export interface JumpOptions {
  gateS: number;
  /** wind along the slope (m/s), positive = headwind (under the skis) */
  wind: number;
  seed: number;
}

export class JumpSim {
  readonly hill: Hill;
  readonly opts: JumpOptions;
  private rng: Rng;

  phase: Phase = 'gate';
  t = 0;
  phaseT = 0;

  // inrun / outrun: position along the profile
  s: number;
  v = 0;
  private pressS: number | null = null;
  private pressV = 0;
  /** stood up on the table: higher drag until the edge */
  standing = false;

  // flight
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  aoa = 0;
  private aoaStart = 0;
  private aoaTarget = AOA_BALANCE;
  private aoaOffset = 0;
  private gust = 0;
  form = 0;
  prep = 0;
  prepKind: LandingKind | null = null;
  private prepT0 = 0;
  crashing: FallCause = 'none';
  private errSum = 0;
  private errN = 0;
  maxH = 0;
  private stallT = 0;
  /** player pitch input not yet applied (deg) */
  private pitchCmd = 0;
  /** passive flight before any (late) takeoff press counts */
  private lateWindowOpen = false;

  takeoff: Takeoff | null = null;
  result: JumpResult | null = null;
  /** messages for the HUD, consumed by the game */
  events: string[] = [];

  constructor(hill: Hill, opts: JumpOptions) {
    this.hill = hill;
    this.opts = opts;
    this.rng = new Rng(opts.seed);
    this.s = opts.gateS;
  }

  get edgeS(): number {
    return this.hill.inrun[this.hill.inrun.length - 1].s;
  }

  /** world position and the angle of the skis (rad, positive nose up) for rendering */
  pose(): { x: number; z: number; skiAngle: number } {
    if (this.phase === 'gate' || this.phase === 'inrun') {
      const p = atS(this.hill.inrun, this.s);
      return { x: p.x, z: p.z, skiAngle: -p.a };
    }
    if (this.phase === 'flight') {
      const dir = Math.atan2(-(this.vz - this.opts.wind * WS), this.vx + this.opts.wind * WC);
      return { x: this.x, z: this.z, skiAngle: this.aoa * DEG - dir };
    }
    const p = atS(this.hill.landing, this.s);
    return { x: p.x, z: p.z, skiAngle: -p.a };
  }

  /** internals for the debug logger */
  debugState() {
    return {
      aoaTarget: this.aoaTarget,
      aoaOffset: this.aoaOffset,
      gust: this.gust,
      vx: this.vx,
      vz: this.vz,
      pressS: this.pressS,
    };
  }

  speed(): number {
    return this.phase === 'flight' ? Math.hypot(this.vx, this.vz) : this.v;
  }

  step(input: StepInput = {}): void {
    const dt = DT;
    this.t += dt;
    this.phaseT += dt;
    switch (this.phase) {
      case 'gate':
        if (input.primary) this.setPhase('inrun');
        break;
      case 'inrun':
        this.stepInrun(dt, input);
        break;
      case 'flight':
        this.stepFlight(dt, input);
        break;
      case 'outrun':
        this.stepOutrun(dt);
        break;
      case 'done':
        break;
    }
  }

  private setPhase(p: Phase) {
    this.phase = p;
    this.phaseT = 0;
  }

  // ---------------------------------------------------------------- inrun
  private stepInrun(dt: number, input: StepInput) {
    if (input.primary && this.pressS === null) {
      this.pressS = this.s;
      this.pressV = Math.max(this.v, 1);
      const tEarly = (this.edgeS - this.s) / this.pressV;
      if (tEarly > PERFECT_WINDOW) this.standing = true;
    }
    const p = atS(this.hill.inrun, this.s);
    const mu = Math.tan(this.hill.spec.inrunFrictionDeg * DEG);
    const area = this.standing ? INRUN_DRAG_UP : INRUN_DRAG;
    const air = this.v + this.opts.wind * 0.15; // the inrun track is mostly sheltered
    const acc =
      G * Math.sin(p.a) - mu * (G * Math.cos(p.a) + this.v * this.v * p.k) - ((0.5 * RHO * area) / MASS) * air * Math.abs(air);
    this.v = Math.max(0, this.v + acc * dt);
    this.s += this.v * dt;
    if (this.s >= this.edgeS) this.leaveTable();
  }

  private leaveTable() {
    const alpha = this.hill.spec.alpha * DEG;
    const v0 = this.v;
    let kind: TakeoffKind = 'none', q = 0, timing = 0;
    if (this.pressS !== null) {
      timing = (this.edgeS - this.pressS) / this.pressV;
      if (timing <= PERFECT_WINDOW) {
        kind = 'perfect';
        q = 1;
      } else {
        kind = 'early';
        q = timing <= 0.35 ? 1 - ((timing - PERFECT_WINDOW) / (0.35 - PERFECT_WINDOW)) * 0.55 : 0.3;
      }
    }
    this.x = 0;
    this.z = 0;
    this.vx = v0 * Math.cos(alpha);
    this.vz = -v0 * Math.sin(alpha);
    this.takeoff = { kind, quality: q, timing, vp: 0, speed: v0 };
    if (kind !== 'none') this.applyTakeoff(q);
    else this.lateWindowOpen = true;
    const dir = Math.atan2(-this.vz, this.vx) / DEG;
    this.aoaStart = -this.hill.spec.alpha + dir;
    this.aoa = this.aoaStart;
    this.setPhase('flight');
    this.setTarget();
  }

  private applyTakeoff(q: number) {
    const alpha = this.hill.spec.alpha * DEG;
    const vp = VP_MAX * q;
    this.vx += vp * Math.sin(alpha);
    this.vz += vp * Math.cos(alpha);
    this.takeoff!.vp = vp;
    this.takeoff!.quality = q;
  }

  /** Angle of attack the opening movement ends at; the takeoff timing decides how far off balance it is. */
  private setTarget() {
    const tk = this.takeoff!;
    const jitter = this.rng.range(-1.5, 1.5);
    if (tk.kind === 'perfect') this.aoaTarget = AOA_BALANCE + jitter;
    else if (tk.kind === 'early') this.aoaTarget = AOA_BALANCE - (1 - tk.quality) * 22 + jitter;
    else if (tk.kind === 'late') this.aoaTarget = AOA_BALANCE + (1 - tk.quality) * 22 + jitter;
    else this.aoaTarget = 44 + jitter;
    const msg = { perfect: 'Idealne wybicie!', early: 'Za wcześnie', late: 'Spóźnione wybicie', none: 'Brak wybicia' }[tk.kind];
    this.events.push(msg);
  }

  // ---------------------------------------------------------------- flight
  private stepFlight(dt: number, input: StepInput) {
    const ft = this.phaseT;
    // late takeoff: a press within 0.08 s after the edge still gives a weak push
    if (this.lateWindowOpen) {
      if (input.primary && ft <= 0.08) {
        const q = 0.85 - (ft / 0.08) * 0.5;
        this.takeoff = { ...this.takeoff!, kind: 'late', timing: -ft };
        this.applyTakeoff(q);
        this.events.length = 0;
        this.setTarget();
        this.lateWindowOpen = false;
        input = { ...input, primary: false };
      } else if (ft > 0.08) this.lateWindowOpen = false;
    }

    // landing preparation
    if (!this.prepKind && ft > 0.25 && (input.primary || input.secondary) && !this.lateWindowOpen) {
      // both buttons together = two feet
      this.prepKind = input.secondary ? 'twofeet' : 'telemark';
      this.prepT0 = ft;
    } else if (this.prepKind === 'telemark' && input.secondary) {
      // the secondary button after the primary switches to the safer two-foot landing (keeps the timing)
      this.prepKind = 'twofeet';
    }
    this.prep = this.prepKind ? Math.min(1, (ft - this.prepT0) / PREP_TIME) : 0;

    // posture: scripted opening into the V position, then an unstable balance the player holds
    this.form = Math.min(1, ft / FORM_TIME);
    const sm = this.form * this.form * (3 - 2 * this.form);
    const base = this.aoaStart + (this.aoaTarget - this.aoaStart) * sm;
    this.gust += (this.rng.range(-1, 1) * 90 - this.gust * 2.5) * dt;
    if (this.crashing === 'none') {
      if (this.prepKind) {
        // preparing to land: the jumper rises toward ~36 deg, steadily
        // standing up for the landing: the skis tip up toward ~48 deg, an air brake
        this.aoaOffset += ((PREP_AOA - (base + this.aoaOffset)) * 3) * dt;
      } else {
        // diverges from the balance point; during the opening it acts on where the posture is heading
        const instab = K_UNSTABLE * sm * (this.aoaTarget + this.aoaOffset - AOA_BALANCE);
        // the body has inertia: mouse input is applied gradually instead of in one step
        this.pitchCmd += input.pitch ?? 0;
        const take = this.pitchCmd * (1 - Math.exp(-dt / PITCH_LAG));
        this.pitchCmd -= take;
        this.aoaOffset += (instab + this.gust * sm) * dt + take;
      }
    } else {
      this.aoaOffset += (this.crashing === 'backward' ? 120 : -120) * dt;
    }
    this.aoa = base + this.aoaOffset;
    // a stall only becomes a backward somersault if it is held for a moment
    this.stallT = this.aoa > 60 ? this.stallT + dt : 0;
    if (this.crashing === 'none' && this.form >= 1) {
      if (this.stallT > 0.3) {
        this.crashing = 'backward';
        this.events.push('Przewrotka do tyłu!');
      } else if (this.aoa < -2) {
        this.crashing = 'forward';
        this.events.push('Nurkowanie!');
      }
    }
    if (this.form >= 1 && !this.prepKind) {
      this.errSum += Math.abs(this.aoa - AOA_BALANCE);
      this.errN++;
    }

    flightStep(this, dt, this.opts.wind, this.aoa, this.form, this.prep);

    const g = landingAtX(this.hill, this.x);
    this.maxH = Math.max(this.maxH, this.z - g.z);
    if (this.x > 0 && this.z <= g.z) this.touchDown(g.a);
  }

  private touchDown(slope: number) {
    const ft = this.phaseT;
    const v = Math.hypot(this.vx, this.vz);
    const dir = Math.atan2(-this.vz, this.vx);
    const imp = dir - slope;
    const vN = v * Math.sin(imp);
    const eLH = (vN * vN) / (2 * G);
    let fall: FallCause = this.crashing;
    let landing: LandingKind | 'none' = this.prepKind ?? 'none';
    let touch = false;
    if (fall === 'none') {
      if (!this.prepKind) {
        if (eLH > 0.45) fall = 'nolanding';
      } else {
        const prepFor = ft - this.prepT0;
        if (prepFor < 0.06) fall = 'late';
        else {
          if (this.prepKind === 'telemark' && prepFor < TELEMARK_PREP) {
            landing = 'twofeet';
            this.events.push('Spóźniony telemark');
          }
          // a telemark that is too hard degrades to two feet; only a really hard landing is a fall
          if (landing === 'telemark' && eLH > TELEMARK_MAX_ELH) {
            landing = 'twofeet';
            this.events.push('Telemark nie wyszedł');
          }
          if (eLH > LANDING_MAX_ELH) fall = 'hard';
          else if (eLH > TWOFEET_MAX_ELH) {
            touch = true;
            this.events.push('Podpórka!');
          }
        }
      }
    }
    const raw = distanceOf(this.x, this.z);
    // the outrun starts at the landing point
    const L = this.hill.landing;
    let i = 1;
    while (i < L.length - 1 && L[i].x < this.x) i++;
    const f = (this.x - L[i - 1].x) / (L[i].x - L[i - 1].x);
    this.s = L[i - 1].s + f * (L[i].s - L[i - 1].s);
    this.v = v * Math.cos(imp) * (fall !== 'none' ? 0.8 : 1);
    this.result = {
      distance: Math.floor(raw * 2) / 2,
      rawDistance: raw,
      landing,
      fall,
      eLH,
      touch,
      landingSpeed: v,
      takeoff: this.takeoff!,
      flightError: this.errN ? this.errSum / this.errN : 30,
      flightTime: ft,
      maxHeight: this.maxH,
    };
    this.events.push(fall !== 'none' ? 'Upadek!' : landing === 'telemark' ? 'Telemark!' : landing === 'twofeet' ? 'Lądowanie na dwie nogi' : 'Lądowanie bez telemarku');
    this.setPhase('outrun');
  }

  // ---------------------------------------------------------------- outrun
  private stepOutrun(dt: number) {
    const p = atS(this.hill.landing, this.s);
    const fallen = this.result!.fall !== 'none';
    const mu = fallen ? 0.35 : Math.tan(3 * DEG);
    let acc = G * Math.sin(p.a) - mu * (G * Math.cos(p.a) + this.v * this.v * Math.max(0, p.k)) - ((0.5 * RHO * 0.5) / MASS) * this.v * this.v;
    // norm 2018: after U the jumper brakes (4.8 m/s^2), below 18 m/s a hockey stop within 20 m
    if (this.s > this.hill.U.s + this.v * 1.0) acc -= this.v > 18 ? 4.8 : 8.1;
    this.v = Math.max(0, this.v + acc * dt);
    this.s += this.v * dt;
    if ((this.v < 0.05 && this.phaseT > 0.5) || this.s >= this.hill.outrunEndS) {
      this.v = 0;
      this.setPhase('done');
    }
  }
}

export interface FlightBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** Translational flight step: gravity, lift and drag from the air-relative velocity. */
export function flightStep(b: FlightBody, dt: number, wind: number, aoa: number, form: number, prep: number) {
  const rx = b.vx + wind * WC, rz = b.vz - wind * WS;
  const sp = Math.hypot(rx, rz) || 1e-6;
  const q = (0.5 * RHO * sp * sp) / MASS;
  // landing posture: upright body, arms out, skis closing: much less lift, much more drag
  const lift = liftArea(aoa) * (0.6 + 0.4 * form) * (1 - 0.45 * prep);
  const drag = dragArea(aoa) + 0.1 * (1 - form) + 0.25 * prep;
  const ex = rx / sp, ez = rz / sp;
  const ax = -ex * q * drag - ez * q * lift;
  const az = -ez * q * drag + ex * q * lift - G;
  b.vx += ax * dt;
  b.vz += az * dt;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
}
