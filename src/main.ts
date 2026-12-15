import * as THREE from 'three';
import type { Hill } from './sim/hill';
import { DesignedHill, designHill } from './sim/design';
import { HILLS, HillDef, hillById } from './sim/hills';
import { AOA_BALANCE, DT, FORM_TIME, JumpSim } from './sim/jump';
import { Rng } from './sim/rng';
import { scoreJump } from './sim/scoring';
import { World } from './render/world';
import { Jumper, POSES, Pose, lerpPose } from './render/jumper';
import { Hud } from './ui/hud';
import { RunLogger } from './debug/runlog';
import { loadSettings, recordsStorage, saveSettings } from './game/settings';
import { Records, localStamp, windBand } from './game/records';
import { Menu } from './ui/menu';

const settings = loadSettings();
const records = new Records(recordsStorage());
const GATE_COUNT = 20, DEFAULT_GATE = 10;
const designCache = new Map<string, DesignedHill>();
let def!: HillDef;
let designed!: DesignedHill;
let hill!: Hill;
let world!: World;
const jumper = new Jumper();

function disposeScene(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      (mat as THREE.MeshStandardMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

function gateOf(id: string): number {
  const g = settings.gates[id];
  return Number.isInteger(g) && g >= 1 && g <= GATE_COUNT ? g : DEFAULT_GATE;
}

/** builds the hill's profile and scene (cached profile; the scene is rebuilt) */
function loadHill(id: string) {
  def = hillById(id);
  settings.hill = def.id;
  saveSettings(settings);
  if (!designCache.has(def.id)) designCache.set(def.id, designHill(def.spec, GATE_COUNT, DEFAULT_GATE));
  designed = designCache.get(def.id)!;
  hill = designed.hill;
  if (world) {
    world.scene.remove(jumper.root);
    disposeScene(world.scene);
  }
  world = new World(hill, designed.gates, def.venue ?? 'classic');
  world.scene.add(jumper.root);
  gate = gateOf(def.id);
  resetSim();
}

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 4000);
function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const hud = new Hud();
let eventT = 0;
const logger = new RunLogger();

// ------------------------------------------------------------------ game state
let gate = DEFAULT_GATE;
let jumpNo = 0;
let sim: JumpSim;
let wind = 0;
let seed = 1;
let resultShownAt = -1;
/** a training session is running (the pause menu can resume it) */
let inTraining = false;
type CamMode = 'side' | 'behind';
const CAM_MODES: CamMode[] = ['side', 'behind'];
const CAM_NAMES: Record<CamMode, string> = { side: 'z boku', behind: 'zza skoczka' };
// the side camera is always the starting view
let camMode: CamMode = 'side';
/** camera distance multiplier, mouse wheel */
const ZOOM_MIN = 0.45, ZOOM_MAX = 2.2;
let zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, settings.zoom || 1));
function saveCam() {
  settings.zoom = zoom;
  settings.gates[def.id] = gate;
  saveSettings(settings);
}
const MOUSE_SENS = 0.07; // deg of angle of attack per pixel
/** mouse up or left = lean back (raise the skis), down or right = lean forward; key I inverts */
let invertMouse = settings.invertMouse;
function mousePitch(dx: number, dy: number): number {
  return -(dx + dy) * MOUSE_SENS * (invertMouse ? -1 : 1);
}
/** mouse movement since the last rendered frame (px), for the log */
const mouseFrame = { dx: 0, dy: 0, input: [] as string[] };

function pickWind(r: Rng): number {
  if (settings.windMode === 'calm') return 0;
  if (settings.windMode === 'fixed') return Math.round(settings.windValue * 10) / 10;
  return Math.round(r.range(-1.5, 2.0) * 10) / 10;
}

/** a fresh jump at the gate, keeping the current wind (used for gate changes and hill loads) */
function resetSim() {
  sim = new JumpSim(hill, { gateS: designed.gates[gate - 1], wind, seed });
  world.setGate(designed.gates[gate - 1]);
  resultShownAt = -1;
  hud.hideResult();
  camInit = false;
  prevSnap = null;
  startLog();
}

function newJump() {
  jumpNo++;
  seed = (jumpNo * 7919 + 13) >>> 0;
  wind = pickWind(new Rng(seed));
  resetSim();
}

function startLog() {
  logger.start({ hill: hill.spec.name, hillId: def.id, seed, wind, gate, gateS: designed.gates[gate - 1], mouseSens: MOUSE_SENS });
}

// ------------------------------------------------------------------ input
const pending = { primary: false, secondary: false, pitch: 0 };
const keys = new Set<string>();

canvas.addEventListener('mousedown', (e) => {
  if (menu.isOpen) return;
  if (document.pointerLockElement !== canvas) {
    try {
      const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      /* pointer lock unavailable: movement still works while the cursor is over the canvas */
    }
  }
  mouseFrame.input.push('mouse' + e.button);
  press(e.button === 2 ? 'secondary' : 'primary');
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (menu.isOpen) return;
    zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom * Math.exp(e.deltaY * 0.001)));
    saveCam();
  },
  { passive: false },
);
document.addEventListener('mousemove', (e) => {
  // browsers can report one huge jump when pointer lock engages: ignore implausible deltas
  if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
  mouseFrame.dx += e.movementX;
  mouseFrame.dy += e.movementY;
  if (sim.phase === 'flight') pending.pitch += mousePitch(e.movementX, e.movementY);
});
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (menu.isOpen) menu.back();
    else openPause();
    return;
  }
  if (menu.isOpen) return;
  keys.add(e.code);
  mouseFrame.input.push(e.code);
  if (e.code === 'KeyL') logger.download();
  if (e.code === 'KeyI') {
    invertMouse = !invertMouse;
    settings.invertMouse = invertMouse;
    saveSettings(settings);
    hud.flash(invertMouse ? 'Mysz odwrócona: w górę = do przodu' : 'Mysz: w górę = do tyłu');
    eventT = performance.now();
  }
  if (e.code === 'Space') press('primary');
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyV') press('secondary');
  if (e.code === 'KeyC') {
    camMode = CAM_MODES[(CAM_MODES.indexOf(camMode) + 1) % CAM_MODES.length];
    saveCam();
    hud.flash('Kamera: ' + CAM_NAMES[camMode]);
    eventT = performance.now();
  }
  if (e.code === 'KeyR') newJump();
  if (sim.phase === 'gate') {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') changeGate(1);
    if (e.code === 'ArrowDown' || e.code === 'KeyS') changeGate(-1);
  }
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

function changeGate(d: number) {
  gate = Math.max(1, Math.min(designed.gates.length, gate + d));
  saveCam();
  resetSim();
}

function press(which: 'primary' | 'secondary') {
  if (sim.phase === 'done' || (sim.phase === 'outrun' && resultShownAt >= 0)) {
    if (which === 'primary') newJump();
    return;
  }
  pending[which] = true;
}

// ------------------------------------------------------------------ render interpolation
// The sim runs at 240 Hz and the screen at its own rate (e.g. 100 Hz = 2 or 3 steps per frame).
// Drawing the latest step makes the jumper advance unevenly (0.22 / 0.33 m per frame), which looks
// like flicker; drawing the state interpolated to the frame's time keeps the motion even.
type Snap = { x: number; z: number; skiAngle: number };
let prevSnap: Snap | null = null;
let rp: Snap = { x: 0, z: 0, skiAngle: 0 };
function snap(): Snap {
  return sim.pose();
}

// ------------------------------------------------------------------ jumper pose
let fallT = 0;
function poseFor(): Pose {
  const s = sim;
  switch (s.phase) {
    case 'gate':
      return POSES.gate;
    case 'inrun':
      return s.standing ? lerpPose(POSES.crouch, POSES.standUp, 0.8) : lerpPose(POSES.gate, POSES.crouch, s.phaseT / 0.8);
    case 'flight': {
      const t = s.phaseT;
      let p = t < 0.15 ? lerpPose(POSES.crouch, POSES.takeoff, t / 0.15) : lerpPose(POSES.takeoff, POSES.flight, (t - 0.15) / (FORM_TIME - 0.1));
      if (s.prepKind) p = lerpPose(p, s.prepKind === 'telemark' ? POSES.telemark : POSES.twofeet, s.prep);
      return p;
    }
    default: {
      const r = s.result!;
      if (r.fall !== 'none') return POSES.lying;
      const land = r.landing === 'telemark' ? POSES.telemark : POSES.twofeet;
      return s.v < 16 ? lerpPose(land, POSES.stand, (16 - s.v) / 10) : land;
    }
  }
}

function updateJumper(dt: number) {
  const p = rp;
  jumper.setPose(poseFor());
  // skis rest on top of the track/snow surface (the track ribbon is 2 cm above the profile)
  const onGround = sim.phase !== 'flight';
  jumper.root.position.set(p.x - (onGround ? Math.sin(p.skiAngle) * 0.05 : 0), p.z + (onGround ? Math.cos(p.skiAngle) * 0.05 : 0), 0);
  jumper.body.rotation.set(0, 0, p.skiAngle);
  jumper.body.position.set(0, 0, 0);
  const fallen = (sim.phase === 'outrun' || sim.phase === 'done') && sim.result!.fall !== 'none';
  if (sim.phase === 'flight' && sim.crashing !== 'none') {
    // tumbling in the air
    fallT += dt;
    jumper.body.rotation.z += (sim.crashing === 'backward' ? 1 : -1) * fallT * 4;
  } else if (fallen) {
    fallT += dt;
    const roll = Math.min(1, fallT / 0.5) * (Math.PI / 2) * 0.92;
    jumper.root.rotation.set(roll, 0, 0);
    jumper.body.position.y = 0.15;
    jumper.body.rotation.y = Math.sin(fallT * 6) * Math.max(0, 1 - fallT) * 0.8;
  } else {
    fallT = 0;
    jumper.root.rotation.set(0, 0, 0);
  }
}

// ------------------------------------------------------------------ camera
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camInit = false;
function updateCamera(dt: number) {
  const p = rp;
  const at = new THREE.Vector3(p.x, p.z + 0.8, 0);
  let want: THREE.Vector3, look: THREE.Vector3, k = 5;
  if (camMode === 'side') {
    // high on the side of the hill, looking across it: inrun and slope show at their true angles
    want = at.clone().add(new THREE.Vector3(0, 5.5, 24).multiplyScalar(zoom));
    look = at.clone().add(new THREE.Vector3(3, -1.5, 0));
    k = sim.phase === 'outrun' || sim.phase === 'done' ? 5 : 8;
  } else if (sim.phase === 'gate' || sim.phase === 'inrun') {
    const dir = new THREE.Vector3(Math.cos(p.skiAngle), Math.sin(p.skiAngle), 0);
    want = at.clone().add(dir.clone().multiplyScalar(-7.5).add(new THREE.Vector3(0, 2.6, 1.2)).multiplyScalar(zoom));
    look = at.clone().addScaledVector(dir, 12);
    k = 8;
  } else {
    want = at.clone().add(new THREE.Vector3(-7.4, 3.2, 1.2).multiplyScalar(zoom));
    look = at.clone().add(new THREE.Vector3(13, -4, 0));
    k = sim.phase === 'flight' ? 7 : 3;
  }
  if (!camInit) {
    camPos.copy(want);
    camLook.copy(look);
    camInit = true;
  }
  const f = 1 - Math.exp(-k * dt);
  camPos.lerp(want, f);
  camLook.lerp(look, Math.min(1, f * 1.6));
  // never below the terrain (nor inside the inrun's snow walls)
  const floor = world.groundAt(camPos.x, camPos.z) + 1.5;
  if (camPos.y < floor) camPos.y = floor;
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  world.followSun(at);
}

// ------------------------------------------------------------------ loop
let acc = 0, last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  acc = menu.isOpen ? 0 : acc + dt;
  while (acc >= DT) {
    let pitch = pending.pitch;
    if (keys.has('ArrowUp')) pitch += 45 * DT * (invertMouse ? -1 : 1);
    if (keys.has('ArrowDown')) pitch -= 45 * DT * (invertMouse ? -1 : 1);
    const input = { primary: pending.primary, secondary: pending.secondary, pitch: sim.phase === 'flight' ? pitch : 0 };
    logger.step(input);
    prevSnap = snap();
    sim.step(input);
    pending.primary = pending.secondary = false;
    pending.pitch = 0;
    acc -= DT;
  }
  if (sim.events.length) {
    for (const ev of sim.events) logger.event(ev);
    hud.flash(sim.events.join(' · '));
    sim.events.length = 0;
    eventT = now;
  }
  if (now - eventT > 1600) hud.flash('');

  const cur = snap();
  const a = prevSnap ? Math.min(1, acc / DT) : 1;
  const pv = prevSnap ?? cur;
  rp = { x: pv.x + (cur.x - pv.x) * a, z: pv.z + (cur.z - pv.z) * a, skiAngle: pv.skiAngle + (cur.skiAngle - pv.skiAngle) * a };
  updateJumper(dt);
  updateCamera(dt);
  logFrame(dt);

  hud.info(hill.spec.name, hill.spec.w, hill.spec.hs, gate, designed.gates.length, wind, CAM_NAMES[camMode], recordsNow());
  hud.speed(sim.phase === 'gate' ? null : sim.speed() * 3.6, sim.takeoff?.speed ? sim.takeoff.speed * 3.6 : null);
  hud.balance(sim.phase === 'flight' && !sim.prepKind && sim.crashing === 'none' ? sim.aoa : null, AOA_BALANCE);
  hud.hint(
    sim.phase === 'gate'
      ? 'Kliknij lub spacja: start · ↑/↓: zmiana belki · C: zmiana kamery · kółko: zoom · Esc: menu'
      : sim.phase === 'inrun'
        ? 'Kliknij na progu, żeby się wybić'
        : sim.phase === 'flight'
          ? (invertMouse ? 'Mysz w górę/prawo: do przodu' : 'Mysz w górę/lewo: do tyłu') + ' · trzymaj znacznik w zielonym · LPM: telemark · PPM lub oba: dwie nogi · I: odwróć mysz · C: zmiana kamery · kółko: zoom'
          : 'Esc: menu',
  );
  if (sim.result && resultShownAt < 0 && (sim.phase === 'done' || sim.phaseT > 1.2)) {
    resultShownAt = now;
    const r = sim.result;
    const score = scoreJump(r, hill.spec.w, hill.spec.pointsPerMeter, seed, hill.spec.kPoints ?? 60);
    let rec = '';
    if (r.fall === 'none') {
      const cfg = { hill: def.id, gate, wind: windBand(wind).id };
      const place = records.add(
        { hill: def.id, gate, wind, distance: r.distance, points: score.total, landing: r.touch ? 'touch' : r.landing, date: localStamp() },
        cfg,
      );
      const hillPlace = records.top({ hill: def.id }, 1)[0]?.distance === r.distance && place === 1;
      rec = hillPlace
        ? 'Rekord skoczni!'
        : place === 1
          ? `Rekord: belka ${gate}, wiatr ${windBand(wind).label}`
          : place <= 10
            ? `${place}. miejsce dla belki ${gate} i tego wiatru`
            : '';
    }
    hud.showResult(r, score, hill.spec.hs, rec);
    logger.setResult(r, score);
  }
  renderer.render(world.scene, camera);
  requestAnimationFrame(frame);
}

function logFrame(dt: number) {
  const p = rp;
  const d = sim.debugState();
  logger.frame({
    dt: dt * 1000,
    phase: sim.phase,
    phaseT: sim.phaseT,
    pos: [jumper.root.position.x, jumper.root.position.y, jumper.root.position.z],
    skiAngle: (p.skiAngle * 180) / Math.PI,
    aoa: sim.phase === 'flight' ? sim.aoa : null,
    speed: sim.speed(),
    s: sim.s,
    mouse: [mouseFrame.dx, mouseFrame.dy],
    pitch: mousePitch(mouseFrame.dx, mouseFrame.dy),
    input: mouseFrame.input.slice(),
    cam: [camera.position.x, camera.position.y, camera.position.z],
    look: [camLook.x, camLook.y, camLook.z],
    extra: {
      invert: invertMouse ? 1 : 0,
      form: sim.form,
      prep: sim.prep,
      crashing: sim.crashing,
      aoaTarget: d.aoaTarget,
      aoaOffset: d.aoaOffset,
      gust: d.gust,
      bodyRotZ: (jumper.body.rotation.z * 180) / Math.PI,
      locked: document.pointerLockElement === canvas ? 1 : 0,
    },
  });
  mouseFrame.dx = mouseFrame.dy = 0;
  mouseFrame.input.length = 0;
}

/** records shown in the HUD: this gate and this jump's wind band, and the whole hill (cached per jump) */
let recCache: { key: string; v: { cfg: number | null; hill: number | null } } = { key: '', v: { cfg: null, hill: null } };
function recordsNow() {
  const key = `${def.id}|${gate}|${windBand(wind).id}|${records.all().length}`;
  if (recCache.key !== key) {
    const cfg = records.best({ hill: def.id, gate, wind: windBand(wind).id });
    const all = records.best({ hill: def.id });
    recCache = { key, v: { cfg: cfg?.distance ?? null, hill: all?.distance ?? null } };
  }
  return recCache.v;
}

function openPause() {
  if (document.pointerLockElement) document.exitPointerLock();
  menu.open(inTraining ? 'pause' : 'main');
}

const menu = new Menu({
  settings,
  records,
  hills: HILLS,
  gateCount: () => GATE_COUNT,
  defaultGate: () => DEFAULT_GATE,
  gateOf,
  selectHill: (id) => {
    if (id !== def.id) {
      inTraining = false;
      loadHill(id);
    }
  },
  setGate: (g) => {
    gate = g;
    saveCam();
    resetSim();
  },
  changed: () => saveSettings(settings),
  start: () => {
    inTraining = true;
    menu.close();
    newJump();
  },
  resume: () => menu.close(),
  canResume: () => inTraining,
});

loadHill(settings.hill);
newJump();
menu.open('main');
requestAnimationFrame(frame);

// dev console access for testing: game.sim, game.press('primary')
if (import.meta.env.DEV) (window as unknown as { game: unknown }).game = { get sim() { return sim; }, get world() { return world; }, press, pending, camera, THREE, menu };
