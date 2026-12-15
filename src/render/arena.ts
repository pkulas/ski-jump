// "Arena" venue: a modern stadium hill. The inrun rides high on a steel truss with slanted legs and a
// glass start cabin, a concrete judges' tower with a cantilevered glass box, stands along the outrun,
// floodlight masts and rocks on the slopes. Built from simple shapes; repeated parts are instanced.
import * as THREE from 'three';
import { Hill, landingAtDistance } from '../sim/hill';
import { Rng } from '../sim/rng';

type Ground = (x: number, lat: number) => number;

const steelMat = () => new THREE.MeshStandardMaterial({ color: 0xe9edf1, roughness: 0.35, metalness: 0.55 });
const concreteMat = () => new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.85 });
const glassMat = () => new THREE.MeshStandardMaterial({ color: 0x8fc4e8, roughness: 0.08, metalness: 0.7, transparent: true, opacity: 0.6 });

/** Collects cylinders between point pairs into one instanced mesh. */
class Beams {
  private mats: THREE.Matrix4[] = [];
  add(a: THREE.Vector3, b: THREE.Vector3, r: number) {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 1e-3) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    this.mats.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(r, len, r)));
  }
  mesh(mat: THREE.Material): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), mat, this.mats.length);
    this.mats.forEach((x, i) => m.setMatrixAt(i, x));
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function buildArena(hill: Hill, ground: Ground, halfWidth: (x: number) => number): THREE.Group {
  const grp = new THREE.Group();
  const steel = steelMat(), concrete = concreteMat(), glass = glassMat();
  const beams = new Beams();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ------------------------------------------------ inrun truss: deck chords, bottom chords, braces
  const inr = hill.inrun;
  const len = inr[inr.length - 1].s;
  const panel = 2.6;
  const depth = (s: number) => 1.6 + 1.4 * (1 - s / len); // deeper girder toward the top
  const at = (s: number) => {
    const p = inr.find((q) => q.s >= s) ?? inr[inr.length - 1];
    const down = V(-Math.sin(p.a), -Math.cos(p.a), 0);
    return { p: V(p.x, p.z, 0), down };
  };
  let prev: { tl: THREE.Vector3; tr: THREE.Vector3; bl: THREE.Vector3; br: THREE.Vector3 } | null = null;
  for (let s = 0; s <= len - 3; s += panel) {
    const { p, down } = at(s);
    const top = p.clone().addScaledVector(down, 0.45);
    const bot = p.clone().addScaledVector(down, 0.45 + depth(s));
    const n = { tl: top.clone().setZ(-2.0), tr: top.clone().setZ(2.0), bl: bot.clone().setZ(-1.1), br: bot.clone().setZ(1.1) };
    beams.add(n.tl, n.bl, 0.07);
    beams.add(n.tr, n.br, 0.07);
    beams.add(n.bl, n.br, 0.06);
    if (prev) {
      beams.add(prev.tl, n.tl, 0.12);
      beams.add(prev.tr, n.tr, 0.12);
      beams.add(prev.bl, n.bl, 0.16);
      beams.add(prev.br, n.br, 0.16);
      beams.add(prev.tl, n.bl, 0.06);
      beams.add(prev.tr, n.br, 0.06);
      beams.add(prev.bl, n.br, 0.05);
    }
    prev = n;
  }

  // ------------------------------------------------ slanted legs (A-frames) from the ground to the girder
  for (const f of [0.12, 0.34, 0.58]) {
    const s = f * len;
    const { p, down } = at(s);
    const topPt = p.clone().addScaledVector(down, 0.45 + depth(s));
    for (const side of [-1, 1]) {
      const footX = topPt.x + 10 + f * 8;
      const foot = V(footX, ground(footX, side * 7) - 0.5, side * 7);
      beams.add(foot, topPt.clone().setZ(side * 1.1), 0.55);
      // a second, steeper leg behind
      const footB = V(topPt.x - 4, ground(topPt.x - 4, side * 5) - 0.5, side * 5);
      beams.add(footB, topPt.clone().setZ(side * 1.1), 0.4);
    }
  }
  // tower under the start: four columns
  const t0 = at(0);
  const topBase = t0.p.clone().addScaledVector(t0.down, 0.45 + depth(0));
  for (const [dx, dz] of [[-6, -2.5], [-6, 2.5], [1, -2.5], [1, 2.5]]) {
    const x = topBase.x + dx;
    beams.add(V(x, ground(x, dz) - 0.5, dz), V(x, topBase.y + 1, dz), 0.45);
  }

  // ------------------------------------------------ glass start cabin above the top of the inrun
  const tp = inr[0];
  const cab = new THREE.Group();
  const cy = tp.z + 2.2;
  cab.add(box(9, 0.35, 8, concrete, tp.x - 3, tp.z - 0.4, 0)); // floor
  cab.add(box(9.6, 0.4, 8.6, steel, tp.x - 3, cy + 2.4, 0)); // roof
  cab.add(box(8.6, 4.4, 7.6, glass, tp.x - 3, cy, 0));
  for (const [dx, dz] of [[-4.3, -3.8], [-4.3, 3.8], [1.3, -3.8], [1.3, 3.8]]) cab.add(box(0.25, 4.6, 0.25, steel, tp.x - 3 + dx, cy, dz));
  grp.add(cab);

  // ------------------------------------------------ judges' tower: concrete core, glass box toward the hill
  {
    const x = 0.68 * hill.spec.w;
    const hw = halfWidth(x);
    const lat = -(hw + 13);
    const g0 = ground(x, lat);
    const lp = landingAtDistance(hill, 0.68 * hill.spec.w) ?? hill.K;
    const top = lp.z + 12;
    grp.add(box(7, top - g0, 7, concrete, x, (top + g0) / 2, lat));
    grp.add(box(11, 4.2, 9, glass, x - 1, top + 2.1, lat + 2.5));
    grp.add(box(11.6, 0.4, 9.6, concrete, x - 1, top + 4.4, lat + 2.5));
    grp.add(box(11.6, 0.4, 9.6, concrete, x - 1, top - 0.2, lat + 2.5));
  }

  // ------------------------------------------------ stands along the outrun (far side) and at its end
  const U = hill.U;
  const endX = hill.landing[hill.landing.length - 1].x;
  const seat = new THREE.MeshStandardMaterial({ color: 0x9ea6ae, roughness: 0.9 });
  const rows = 11;
  for (const [x0, x1] of [[U.x - 34, U.x + 6], [U.x + 10, U.x + 50], [U.x + 54, U.x + 84]]) {
    const hw = halfWidth((x0 + x1) / 2);
    const g0 = ground((x0 + x1) / 2, -(hw + 6));
    for (let i = 0; i < rows; i++) {
      const hgt = 0.55 * (i + 1);
      grp.add(box(x1 - x0, hgt, 0.95, i % 2 ? seat : concrete, (x0 + x1) / 2, g0 + hgt / 2, -(hw + 6 + i * 0.95)));
    }
    grp.add(box(x1 - x0, 0.55 * rows + 1.4, 0.4, concrete, (x0 + x1) / 2, g0 + (0.55 * rows + 1.4) / 2, -(hw + 6 + rows * 0.95)));
  }
  {
    // end stand, facing up the hill
    const g0 = U.z;
    for (let i = 0; i < 9; i++) {
      const hgt = 0.55 * (i + 1);
      grp.add(box(0.95, hgt, 46, i % 2 ? seat : concrete, endX + 4 + i * 0.95, g0 + hgt / 2, -6));
    }
  }

  // ------------------------------------------------ floodlight masts
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d6, emissiveIntensity: 0.9 });
  for (const [d, lat] of [
    [hill.spec.w * 0.75, -1],
    [hill.spec.hs + 10, -1],
    [hill.spec.hs + 45, -1],
    [hill.spec.w * 0.75, 1],
    [hill.spec.hs + 45, 1],
  ] as const) {
    const lp = landingAtDistance(hill, d);
    const x = lp ? lp.x : U.x + (d - hill.spec.hs);
    const z = lat < 0 ? -(halfWidth(x) + 20) : halfWidth(x) + 46;
    const g0 = ground(x, z);
    beams.add(V(x, g0 - 0.5, z), V(x, g0 + 30, z), 0.3);
    const head = box(4.5, 2.4, 0.7, lamp, x, g0 + 31, z);
    head.rotation.y = Math.PI / 2;
    head.rotation.x = lat < 0 ? 0.35 : -0.35;
    grp.add(head);
  }

  // ------------------------------------------------ rocks on the slopes
  const rng = new Rng(31);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0x7f7a72, roughness: 1, flatShading: true }), 140);
  let n = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let tries = 0; n < 140 && tries < 2000; tries++) {
    const x = rng.range(hill.inrun[0].x, U.x);
    // far side of the hill, and under the inrun; never between the side camera and the hill
    const side = x < 0 && rng.next() < 0.5 ? 1 : -1;
    const lat = side * (halfWidth(Math.max(0, x)) + rng.range(5, 50));
    if (Math.abs(lat) < 14 && x < 0) continue;
    if (side < 0 && x > U.x - 45) continue; // the stands
    if (side < 0 && x > 0.5 * hill.spec.w && x < 0.85 * hill.spec.w && lat > -(halfWidth(x) + 22)) continue; // judges' tower
    const r = rng.range(0.6, 2.4);
    q.setFromEuler(new THREE.Euler(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3)));
    m.compose(V(x, ground(x, lat) + r * 0.2, lat), q, V(r * rng.range(1, 1.6), r * 0.7, r));
    rocks.setMatrixAt(n++, m);
  }
  rocks.count = n;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  grp.add(rocks);

  grp.add(beams.mesh(steel));
  return grp;
}
