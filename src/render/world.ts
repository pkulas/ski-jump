// The 3D scene: hill, terrain, forest, structures, sky. Sim (x, z) maps to three (x, y); lateral = three z.
import * as THREE from 'three';
import { Hill, PPoint, distanceOf, landingAtDistance, landingAtX } from '../sim/hill';
import { Rng } from '../sim/rng';
import { buildArena } from './arena';

/** Look of the venue: a classic hill in the forest, or a modern stadium ("arena"). */
export type Venue = 'classic' | 'arena';

const SNOW = new THREE.Color(0xf3f7fb);

/** Half width of the prepared landing hill (m) at horizontal position x. */
export function hillHalfWidth(hill: Hill, x: number): number {
  const kx = hill.K.x, ux = hill.U.x;
  if (x <= 0) return 5;
  if (x <= kx) return 5 + (x / kx) * 10;
  if (x <= ux) return 15 + ((x - kx) / (ux - kx)) * 4;
  return 19 + Math.min(8, (x - ux) * 0.25);
}

/** Terrain height under/around the hill. */
function inrunZAtX(hill: Hill, x: number): number {
  const P = hill.inrun;
  if (x <= P[0].x) return P[0].z + (P[0].x - x) * Math.tan(P[0].a);
  let lo = 0, hi = P.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (P[m].x <= x) lo = m;
    else hi = m;
  }
  return P[lo].z + ((x - P[lo].x) / (P[hi].x - P[lo].x)) * (P[hi].z - P[lo].z);
}

export function terrainHeight(hill: Hill, x: number, lat: number, noise: (x: number, y: number) => number, venue: Venue = 'classic'): number {
  const s = hill.spec.s;
  let base: number;
  // under the inrun: a slope (gentler in the arena, so the inrun stands high on its truss), but always
  // well below the track (the inrun curve dips under that line)
  const slope = venue === 'arena' ? 14 : 27;
  if (x < 0) base = Math.min(-s + -x * Math.tan(slope * (Math.PI / 180)) - 0.6, inrunZAtX(hill, x) - 2.5);
  else base = landingAtX(hill, x).z - 0.8;
  const hw = hillHalfWidth(hill, Math.max(0, x)) + 3;
  const out = Math.max(0, Math.abs(lat) - hw);
  // arena: flat ground for the stands beside the outrun (far side)
  if (venue === 'arena' && lat < 0 && x > hill.U.x - 45) return base + Math.min(out, 30) * 0.02 + Math.max(0, out - 30) * 0.3;
  // the hill sits in a valley: slopes rise on both sides
  return base + out * 0.32 + Math.min(1, out / 25) * noise(x * 0.02, lat * 0.02) * 9;
}

function valueNoise(seed: number) {
  const rng = new Rng(seed);
  const g: number[] = Array.from({ length: 256 }, () => rng.next());
  const h = (i: number, j: number) => g[(((i * 73856093) ^ (j * 19349663)) >>> 0) % 256];
  const sm = (t: number) => t * t * (3 - 2 * t);
  const n = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), fx = sm(x - i), fy = sm(y - j);
    const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  return (x: number, y: number) => n(x, y) * 0.65 + n(x * 2.3, y * 2.3) * 0.35 - 0.5;
}

function textSprite(text: string, color = '#1b2430', size = 64): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.font = `700 ${size}px "Barlow Condensed", Arial Narrow, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, 128, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sp.scale.set(4, 2, 1);
  return sp;
}

export class World {
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  private hill: Hill;
  private gateBar!: THREE.Mesh;
  private noise!: (x: number, y: number) => number;
  private venue: Venue;
  private sunOffset: THREE.Vector3;

  constructor(hill: Hill, gateS: number[], venue: Venue = 'classic') {
    this.hill = hill;
    this.venue = venue;
    const arena = venue === 'arena';
    // arena: low, warm afternoon sun
    this.sunOffset = arena ? new THREE.Vector3(-60, 58, 40) : new THREE.Vector3(-40, 70, 45);
    const s = this.scene;
    const fogColor = new THREE.Color(0xc9d9ea);
    s.fog = new THREE.Fog(fogColor, 160, 900);
    s.add(this.sky());

    s.add(new THREE.HemisphereLight(0xcfe4ff, 0xe8eef5, 1.25));
    this.sun = new THREE.DirectionalLight(arena ? 0xfff0dc : 0xfff1dc, arena ? 2.6 : 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -25;
    sc.right = 25;
    sc.top = 25;
    sc.bottom = -25;
    sc.near = 1;
    sc.far = 200;
    this.sun.shadow.bias = -0.0005;
    s.add(this.sun, this.sun.target);

    const noise = valueNoise(17);
    this.noise = noise;
    s.add(this.terrain(noise));
    s.add(this.landingMesh());
    s.add(this.markings());
    s.add(this.inrunStructure(gateS, noise));
    s.add(this.forest(noise));
    s.add(this.mountains());
    if (arena) s.add(buildArena(hill, (x, lat) => this.groundAt(x, lat), (x) => hillHalfWidth(hill, x)));
    else s.add(this.judgeTower(noise));
  }

  setGate(gateS: number) {
    const p = this.hill.inrun.find((q) => q.s >= gateS)!;
    this.gateBar.position.set(p.x - 0.15, p.z + 0.45, 0);
  }

  /** terrain height at (x, lateral) — used to keep the camera above ground */
  groundAt(x: number, lat: number): number {
    return terrainHeight(this.hill, x, lat, this.noise, this.venue);
  }

  /** keep the shadow frustum on the jumper */
  followSun(target: THREE.Vector3) {
    // move the shadow camera in whole shadow-map texels, or shadow edges shimmer as it follows the jumper
    const off = this.sunOffset.clone();
    const zA = off.clone().normalize();
    const xA = new THREE.Vector3(0, 1, 0).cross(zA).normalize();
    const yA = zA.clone().cross(xA);
    const cam = this.sun.shadow.camera;
    const texel = (cam.right - cam.left) / this.sun.shadow.mapSize.x;
    const sx = Math.round(target.dot(xA) / texel) * texel;
    const sy = Math.round(target.dot(yA) / texel) * texel;
    const sz = target.dot(zA);
    const snapped = xA.multiplyScalar(sx).add(yA.multiplyScalar(sy)).add(zA.multiplyScalar(sz));
    this.sun.position.copy(snapped).add(off);
    this.sun.target.position.copy(snapped);
  }

  private sky(): THREE.Mesh {
    const g = new THREE.SphereGeometry(2500, 32, 16);
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x3f78c4) },
        mid: { value: new THREE.Color(this.venue === 'arena' ? 0xb6d0ea : 0xa9c9ec) },
        low: { value: new THREE.Color(this.venue === 'arena' ? 0xf1e9e0 : 0xe7eef6) },
      },
      vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vp; void main(){ float h = vp.y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(0.08, 0.6, h)) : mix(low, mid, smoothstep(-0.05, 0.08, h)); gl_FragColor = vec4(c, 1.0); }',
    });
    return new THREE.Mesh(g, m);
  }

  private terrain(noise: (x: number, y: number) => number): THREE.Mesh {
    const h = this.hill;
    const x0 = h.inrun[0].x - 60, x1 = h.landing[h.landing.length - 1].x + 160;
    const nx = Math.ceil((x1 - x0) / 4), nz = 110;
    const g = new THREE.PlaneGeometry(1, 1, nx, nz);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const snowA = new THREE.Color(0xeef3f8), snowB = new THREE.Color(0xd9e3ee);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5, v = pos.getY(i) + 0.5;
      const x = x0 + u * (x1 - x0);
      // v runs toward -z so the triangles face up (with +z they faced down and the terrain was invisible from above)
      const lat = (0.5 - v) * 440;
      const y = terrainHeight(h, x, lat, noise, this.venue);
      pos.setXYZ(i, x, y, lat);
      const c = snowA.clone().lerp(snowB, Math.min(1, Math.abs(noise(x * 0.08, lat * 0.08)) * 2));
      c.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    m.receiveShadow = true;
    return m;
  }

  /** Ribbon along a profile: lateral cross-section given by halfWidth, raised snow walls at the edges. */
  private ribbon(pts: PPoint[], halfWidth: (p: PPoint) => number, wall: number, colorAt: (p: PPoint, t: number) => THREE.Color, lift = 0): THREE.Mesh {
    const nl = 14;
    const verts: number[] = [], cols: number[] = [], idx: number[] = [];
    pts.forEach((p, i) => {
      const hw = halfWidth(p);
      for (let j = 0; j <= nl; j++) {
        const t = j / nl;
        const lat = (t - 0.5) * 2 * (hw + 1.2);
        const edge = Math.max(0, Math.abs(lat) - hw);
        const y = p.z + lift + (edge > 0 ? wall * Math.min(1, edge / 0.6) : 0);
        verts.push(p.x, y, lat);
        colorAt(p, edge > 0 ? -1 : t).toArray(cols, cols.length);
        if (i > 0 && j < nl) {
          const a = (i - 1) * (nl + 1) + j, b = a + 1, c = a + nl + 1, d = c + 1;
          idx.push(a, b, c, b, d, c);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
    m.receiveShadow = true;
    return m;
  }

  private landingMesh(): THREE.Mesh {
    const h = this.hill;
    const pts = h.landing.filter((_, i) => i % 1 === 0);
    const wallCol = new THREE.Color(0xdfe8f2);
    return this.ribbon(pts, (p) => hillHalfWidth(h, p.x), 0.9, (p, t) => {
      if (t < 0) return wallCol;
      // groomed snow with faint lengthwise tracks
      const c = SNOW.clone();
      const stripe = Math.abs(Math.sin(t * Math.PI * 9)) < 0.12 ? 0.97 : 1;
      return c.multiplyScalar(stripe * (p.x < 0 ? 0.97 : 1));
    });
  }

  /** Distance lines across the landing hill, side numbers, K and HS marks. */
  private markings(): THREE.Group {
    const h = this.hill, grp = new THREE.Group();
    const w = h.spec.w, hs = h.spec.hs;
    const lineMat = new THREE.MeshBasicMaterial({ color: 0x2f6fd6, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const kMat = new THREE.MeshBasicMaterial({ color: 0xd7261e, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const hsMat = new THREE.MeshBasicMaterial({ color: 0x0f8a3c, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const line = (d: number, mat: THREE.Material, width: number) => {
      const p = landingAtDistance(h, d);
      if (!p) return;
      const hw = hillHalfWidth(h, p.x);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(width, hw * 2), mat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.order = 'YXZ';
      m.rotation.set(-Math.PI / 2, 0, 0);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -p.a);
      m.quaternion.premultiply(q);
      m.position.set(p.x, p.z + 0.02, 0);
      grp.add(m);
      return p;
    };
    for (let d = 50; d <= hs + 10; d += 5) {
      if (Math.abs(d - w) < 0.1) continue;
      const p = line(d, lineMat, d % 10 === 0 ? 0.22 : 0.1);
      if (p && d % 10 === 0) {
        for (const side of [-1, 1]) {
          const t = textSprite(String(d));
          t.position.set(p.x, p.z + 1.9, side * (hillHalfWidth(h, p.x) + 1.6));
          grp.add(t);
        }
      }
    }
    line(w, kMat, 0.45);
    line(hs, hsMat, 0.35);
    for (const side of [-1, 1]) {
      const k = landingAtDistance(h, w)!;
      const kt = textSprite('K', '#d7261e', 90);
      kt.position.set(k.x, k.z + 2.4, side * (hillHalfWidth(h, k.x) + 1.6));
      grp.add(kt);
      const l = landingAtDistance(h, hs)!;
      const ht = textSprite('HS ' + hs, '#0f8a3c', 60);
      ht.position.set(l.x, l.z + 2.4, side * (hillHalfWidth(h, l.x) + 1.6));
      grp.add(ht);
    }
    // side boards along the landing area
    const arena = this.venue === 'arena';
    const boardMat = new THREE.MeshStandardMaterial({ color: arena ? 0xdfe5ec : 0x2b4f8f, roughness: 0.6 });
    const ledMat = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x5fd4ff, emissiveIntensity: 1.2 });
    for (let d = 40; d <= hs + 20; d += 2) {
      const p = landingAtDistance(h, d);
      if (!p) continue;
      for (const side of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.8, 0.08), boardMat);
        b.position.set(p.x, p.z + 1.25, side * (hillHalfWidth(h, p.x) + 0.9));
        b.rotation.z = -p.a;
        b.castShadow = true;
        grp.add(b);
        if (arena) {
          const led = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.06, 0.1), ledMat);
          led.position.set(0, 0.42, 0);
          b.add(led);
        }
      }
    }
    return grp;
  }

  private inrunStructure(gates: number[], noise: (x: number, y: number) => number): THREE.Group {
    const h = this.hill, grp = new THREE.Group();
    const ice = new THREE.Color(0xe9f2fa), groove = new THREE.Color(0xa8bfd6), deck = new THREE.Color(0x8b939c);
    // track with two ski grooves
    grp.add(
      this.ribbon(h.inrun, () => 1.4, 0.35, (_, t) => {
        if (t < 0) return deck;
        return Math.abs(t - 0.38) < 0.04 || Math.abs(t - 0.62) < 0.04 ? groove : ice;
      }, 0.02),
    );
    // structure under the track
    const steel = new THREE.MeshStandardMaterial({ color: 0x5d6873, roughness: 0.6, metalness: 0.4 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x6f7a85, roughness: 0.7 });
    for (let i = 1; i < h.inrun.length; i++) {
      const a = h.inrun[i - 1], b = h.inrun[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(len + 0.02, 0.35, 4.2), deckMat);
      slab.position.set((a.x + b.x) / 2, (a.z + b.z) / 2 - 0.22, 0);
      slab.rotation.z = Math.atan2(b.z - a.z, b.x - a.x);
      slab.castShadow = true;
      slab.receiveShadow = true;
      grp.add(slab);
    }
    for (let s = 2; this.venue === 'classic' && s < h.inrun[h.inrun.length - 1].s - 1; s += 7) {
      const p = h.inrun.find((q) => q.s >= s)!;
      const ground = terrainHeight(h, p.x, 0, noise);
      const height = p.z - 0.4 - ground;
      if (height < 0.5) continue;
      for (const side of [-1.8, 1.8]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, height, 0.35), steel);
        col.position.set(p.x, ground + height / 2, side);
        col.castShadow = true;
        grp.add(col);
      }
    }
    // start gates: small numbered posts beside the track; the chosen gate gets the bar (setGate)
    const postMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, metalness: 0.5, roughness: 0.4 });
    gates.forEach((gs) => {
      const p = h.inrun.find((q) => q.s >= gs)!;
      for (const side of [-1.75, 1.75]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), postMat);
        post.position.set(p.x, p.z + 0.25, side);
        grp.add(post);
      }
    });
    this.gateBar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.5, 8), new THREE.MeshStandardMaterial({ color: 0xf2c12e, metalness: 0.3, roughness: 0.4 }));
    this.gateBar.rotation.x = Math.PI / 2;
    grp.add(this.gateBar);
    // start hut at the top (the arena has a glass cabin instead)
    const top = h.inrun[0];
    if (this.venue === 'classic') {
    const hut = new THREE.Mesh(new THREE.BoxGeometry(5, 3.2, 6), new THREE.MeshStandardMaterial({ color: 0x7a4a2c, roughness: 0.8 }));
    hut.position.set(top.x - 2, top.z + 1.4, 0);
    hut.castShadow = true;
    grp.add(hut);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.3, 6.6), new THREE.MeshStandardMaterial({ color: 0x3b3f45 }));
    roof.position.set(top.x - 2, top.z + 3.1, 0);
    grp.add(roof);
    }
    // takeoff edge: dark lip
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.4, 3.0), new THREE.MeshStandardMaterial({ color: 0x3a4450 }));
    lip.position.set(0.07, -0.2, 0);
    grp.add(lip);
    return grp;
  }

  private forest(noise: (x: number, y: number) => number): THREE.Group {
    const h = this.hill, grp = new THREE.Group(), rng = new Rng(99);
    const cone = new THREE.ConeGeometry(1, 1, 7);
    cone.translate(0, 0.5, 0);
    const trunk = new THREE.CylinderGeometry(0.12, 0.16, 1, 5);
    trunk.translate(0, 0.5, 0);
    const N = 1800;
    const leaves = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: 0x1f4a32, roughness: 0.9, flatShading: true }), N * 2);
    const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x4a3526 }), N);
    const snowCaps = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: 0xf2f6fa, roughness: 0.9, flatShading: true }), N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const x0 = h.inrun[0].x - 40, x1 = h.landing[h.landing.length - 1].x + 120;
    let n = 0, tries = 0;
    while (n < N && tries++ < N * 20) {
      const x = rng.range(x0, x1), lat = rng.range(-210, 210) ;
      // the +z side stays open: the side camera stands there
      const clear = hillHalfWidth(h, Math.max(0, x)) + 7 + (x < 0 ? 4 : 0) + (lat > 0 ? 26 : 0);
      if (Math.abs(lat) < clear) continue;
      if (noise(x * 0.03 + 5, lat * 0.03) < -0.18) continue; // clearings
      // arena: no trees on the stands' side of the outrun and around the judges' tower
      if (this.venue === 'arena' && lat < 0 && (x > h.U.x - 60 || (x > 0.4 * h.spec.w && x < h.spec.w && lat > -hillHalfWidth(h, x) - 30))) continue;
      const y = terrainHeight(h, x, lat, noise, this.venue);
      const ht = rng.range(7, 15);
      const wd = ht * rng.range(0.26, 0.34);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.28));
      m.compose(p.set(x, y, lat), q, sc.set(1, ht * 0.25, 1));
      trunks.setMatrixAt(n, m);
      m.compose(p.set(x, y + ht * 0.18, lat), q, sc.set(wd, ht * 0.62, wd));
      leaves.setMatrixAt(n * 2, m);
      m.compose(p.set(x, y + ht * 0.48, lat), q, sc.set(wd * 0.7, ht * 0.52, wd * 0.7));
      leaves.setMatrixAt(n * 2 + 1, m);
      m.compose(p.set(x, y + ht * 0.72, lat), q, sc.set(wd * 0.35, ht * 0.3, wd * 0.35));
      snowCaps.setMatrixAt(n, m);
      n++;
    }
    leaves.count = n * 2;
    trunks.count = n;
    snowCaps.count = n;
    leaves.castShadow = true;
    grp.add(leaves, trunks, snowCaps);
    return grp;
  }

  private mountains(): THREE.Group {
    const grp = new THREE.Group(), rng = new Rng(5);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8ea6bf, roughness: 1, flatShading: true });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 1, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const ang = rng.range(-1.3, 1.3);
      const dist = rng.range(900, 1500);
      const x = 120 + Math.cos(ang) * dist, z = Math.sin(ang) * dist * 1.4;
      const hgt = rng.range(180, 420), rad = hgt * rng.range(1.3, 2.0);
      const c = new THREE.Mesh(new THREE.ConeGeometry(rad, hgt, 6), mat);
      c.position.set(x, -140 + hgt / 2, z);
      grp.add(c);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.32, hgt * 0.32, 6), capMat);
      cap.position.set(x, -140 + hgt - hgt * 0.16, z);
      grp.add(cap);
    }
    return grp;
  }

  private judgeTower(noise: (x: number, y: number) => number): THREE.Group {
    // FIS norm: d = 0.6..0.8 w from the takeoff, q = 0.25..0.5 w from the hill axis
    const h = this.hill, grp = new THREE.Group();
    const x = 0.7 * h.spec.w, lat = -0.33 * h.spec.w;
    const ground = terrainHeight(h, x, lat, noise);
    const p = landingAtX(h, x);
    const top = p.z + 10;
    const body = new THREE.Mesh(new THREE.BoxGeometry(7, top - ground, 5), new THREE.MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.7 }));
    body.position.set(x, (top + ground) / 2, lat);
    body.castShadow = true;
    grp.add(body);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(7.1, 2, 5.1), new THREE.MeshStandardMaterial({ color: 0x24384f, roughness: 0.2, metalness: 0.6 }));
    glass.position.set(x, top - 2, lat);
    grp.add(glass);
    return grp;
  }

  distanceAt(x: number, z: number) {
    return distanceOf(x, z);
  }
}
