// Procedural jumper built from simple shapes. A pose is a set of segment angles in the jumper's
// sagittal plane (deg, measured from the skis' forward axis, counter-clockwise; 90 = straight up).
import * as THREE from 'three';

export interface Pose {
  shin: number;
  thigh: number;
  torso: number;
  arm: number;
  /** arms raised sideways (0 = along the body plane, 1 = straight out) */
  armOut: number;
  /** ski V opening, each ski yawed outwards (deg) */
  vOpen: number;
  /** telemark: 0 = feet together, 1 = full telemark step */
  tele: number;
}

export const POSES: Record<string, Pose> = {
  stand: { shin: 84, thigh: 96, torso: 82, arm: 262, armOut: 0.05, vOpen: 0, tele: 0 },
  gate: { shin: 70, thigh: 130, torso: 55, arm: 250, armOut: 0.1, vOpen: 0, tele: 0 },
  crouch: { shin: 58, thigh: 168, torso: 14, arm: 196, armOut: 0, vOpen: 0, tele: 0 },
  standUp: { shin: 74, thigh: 112, torso: 45, arm: 205, armOut: 0, vOpen: 0, tele: 0 },
  takeoff: { shin: 62, thigh: 70, torso: 52, arm: 210, armOut: 0, vOpen: 4, tele: 0 },
  flight: { shin: 14, thigh: 13, torso: 15, arm: 192, armOut: 0.08, vOpen: 17, tele: 0 },
  telemark: { shin: 70, thigh: 108, torso: 64, arm: 205, armOut: 0.85, vOpen: 0, tele: 1 },
  twofeet: { shin: 68, thigh: 118, torso: 58, arm: 210, armOut: 0.6, vOpen: 0, tele: 0 },
  lying: { shin: 4, thigh: 2, torso: 0, arm: 175, armOut: 0.4, vOpen: 8, tele: 0 },
};

export function lerpPose(a: Pose, b: Pose, f: number): Pose {
  const t = Math.max(0, Math.min(1, f));
  const o = {} as Pose;
  for (const k of Object.keys(a) as (keyof Pose)[]) o[k] = a[k] + (b[k] - a[k]) * t;
  return o;
}

const SKI_LEN = 2.5;
/** ski length behind the binding (m) */
const TAIL = 1.0;
const SHIN = 0.47, THIGH = 0.46, TORSO = 0.62, ARM = 0.6;

function seg(len: number, thick: number, mat: THREE.Material): THREE.Mesh {
  const g = new THREE.BoxGeometry(len, thick, thick);
  g.translate(len / 2, 0, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

export class Jumper {
  readonly root = new THREE.Group();
  /** body group: rotated by the ski angle; root carries world position and the fall tumble */
  readonly body = new THREE.Group();
  private skis: THREE.Mesh[] = [];
  private legs: { shin: THREE.Mesh; thigh: THREE.Mesh; side: number }[] = [];
  private torso: THREE.Mesh;
  private head: THREE.Mesh;
  private arms: { m: THREE.Mesh; side: number }[] = [];

  constructor() {
    const suit = new THREE.MeshStandardMaterial({ color: 0xd8262e, roughness: 0.55 });
    const suit2 = new THREE.MeshStandardMaterial({ color: 0x1b2a6b, roughness: 0.55 });
    const skiMat = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.35, metalness: 0.2 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xf2c12e, roughness: 0.4 });
    const helmet = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.3 });

    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(SKI_LEN, 0.025, 0.105);
      g.translate(SKI_LEN * 0.5 - TAIL, 0, 0); // binding TAIL m from the tail, tip ahead
      const ski = new THREE.Mesh(g, skiMat);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.108), tipMat);
      tip.position.set(SKI_LEN - TAIL - 0.15, 0.003, 0);
      ski.add(tip);
      ski.castShadow = true;
      ski.position.z = side * 0.11;
      this.body.add(ski);
      this.skis.push(ski);
      const shin = seg(SHIN, 0.12, suit);
      const thigh = seg(THIGH, 0.15, suit);
      this.body.add(shin, thigh);
      this.legs.push({ shin, thigh, side });
    }
    this.torso = seg(TORSO, 0.27, suit2);
    this.body.add(this.torso);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), helmet);
    this.head.castShadow = true;
    this.body.add(this.head);
    for (const side of [-1, 1]) {
      const m = seg(ARM, 0.09, suit);
      this.body.add(m);
      this.arms.push({ m, side });
    }
    this.root.add(this.body);
  }

  setPose(p: Pose) {
    const r = THREE.MathUtils.degToRad;
    const v = r(p.vOpen);
    // V style: the skis open around the tails, so the feet move apart while the tails stay together
    // (the tail is TAIL m behind the binding; without this the tails would cross into an X)
    const footZ = (side: number) => side * (0.11 + Math.sin(v) * TAIL * 0.95);
    this.skis.forEach((s, i) => {
      const side = i === 0 ? -1 : 1;
      s.rotation.y = -side * v;
      s.position.x = side === 1 ? -0.35 * p.tele : 0.15 * p.tele;
      s.position.z = footZ(side);
    });
    let hip = new THREE.Vector2(0, 0), shoulder = new THREE.Vector2();
    for (const leg of this.legs) {
      // telemark: right leg trails with a lower knee
      const back = leg.side === 1 ? p.tele : 0;
      const front = leg.side === -1 ? p.tele : 0;
      const shinA = r(p.shin - back * 40 + front * 8);
      const thighA = r(p.thigh + back * 22 - front * 10);
      const ax = leg.side === 1 ? -0.35 * p.tele : 0.15 * p.tele;
      const ankle = new THREE.Vector2(ax, 0.06);
      const knee = ankle.clone().add(new THREE.Vector2(Math.cos(shinA), Math.sin(shinA)).multiplyScalar(SHIN));
      const h = knee.clone().add(new THREE.Vector2(Math.cos(thighA), Math.sin(thighA)).multiplyScalar(THIGH));
      const fz = footZ(leg.side);
      leg.shin.position.set(ankle.x, ankle.y, fz);
      leg.shin.rotation.z = shinA;
      leg.thigh.position.set(knee.x, knee.y, (fz + leg.side * 0.11) / 2);
      leg.thigh.rotation.z = thighA;
      if (leg.side === -1) hip = h;
    }
    const tA = r(p.torso);
    shoulder = hip.clone().add(new THREE.Vector2(Math.cos(tA), Math.sin(tA)).multiplyScalar(TORSO));
    this.torso.position.set(hip.x, hip.y, 0);
    this.torso.rotation.z = tA;
    const hd = shoulder.clone().add(new THREE.Vector2(Math.cos(tA), Math.sin(tA)).multiplyScalar(0.14));
    this.head.position.set(hd.x, hd.y, 0);
    const aA = r(p.arm);
    for (const a of this.arms) {
      a.m.position.set(shoulder.x - Math.cos(tA) * 0.05, shoulder.y - Math.sin(tA) * 0.05, a.side * 0.2);
      a.m.rotation.set(0, 0, 0);
      a.m.rotation.order = 'YZX';
      a.m.rotation.z = aA;
      a.m.rotation.y = -a.side * p.armOut * 1.3;
    }
  }
}
