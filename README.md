# Ski jump

A ski jumping game in Three.js: training mode (choose hill, gate, wind) with records per hill, gate
and wind band. Physics from published measurements.

- **Hill:** Park City K120 / HS134, profile data from W. Müller, *The physics of ski jumping*
  (`docs/Muller-physics-of-ski-jumping.pdf`, Fig. 8). The missing parts (knoll, gates, outrun) follow
  the FIS Jumping Hills Construction Norm 2018 (`docs/FIS-jumping-hills-construction-norm-2018.pdf`).
- **Flight:** point mass in the vertical plane of the hill axis. Lift and drag come from Müller's
  wind-tunnel fits L(α), D(α) (Fig. 5a). Mass 65 kg, ρ 1.15, constant for every jump.
- **Hills:** Park City K120 (real profile) and two fictional hills generated from the norm
  (`specFromNorm`): Jodłowa K90 / HS100 and Granitowa K125 / HS139 (arena look), plus the ski
  flying hill Wielka Turnia K225 / HS250: the norm's shapes, with h/n 0.64 and a 11.5° table chosen
  by simulation (the norm's program excludes flying hills): v0 ~105 km/h, ~7.4 s to K. Flying hill
  scoring: K = 120 points, 1.2 per metre.
- **Records:** every landed jump is stored in the browser (localStorage) and ranked by hill, gate
  and wind band (calm = ±0.5 m/s); shown in Training → Rekordy and in the HUD while jumping.

## Controls

| | |
|---|---|
| Click / Space | start from the gate; take off at the edge |
| Mouse up or left (↑) / down or right (↓) | lean back / forward in flight (keep the marker in the green zone); I inverts |
| Left click / Space in flight | telemark landing |
| Right click, both buttons, or right after left / Shift | two-foot landing (safer; a too-hard telemark also ends on two feet) |
| ↑ / ↓ at the gate | change gate (remembered across reloads) |
| C | camera: side (always the starting view; high, across the hill) / behind |
| Mouse wheel | zoom the camera (0.45×–2.2×) |
| R | restart the jump |
| Esc / P | pause and menu |
| L | download the last run log |

## Commands

- `npm run dev` — dev server on port 5190
- `npm test` — physics tests (Vitest)
- `npm run sim` — headless bot jumps: timing, wind, gates
- `npm run typecheck`
- `npm run replay [-- logs/run-....json]` — replay a saved run headlessly (newest by default) and print
  the flight: angle, height, mouse movement, slow frames
- `npm run tune` — multi-seed playability check (no input vs human-like control)

## Debug logs

In dev every jump is saved to `logs/run-<time>.json`: each rendered frame (phase, jumper position
and angles, speed, mouse dx/dy, keys, camera position and target, frame time, pointer lock) and the
sparse per-step sim inputs, which replay the jump exactly.

## Layout

- `src/sim/` — deterministic simulation, no rendering: `hill.ts` (profile), `aero.ts`, `jump.ts`
  (inrun, takeoff, flight, landing, outrun), `design.ts` (design speed, gates), `scoring.ts`.
- `src/render/` — `world.ts` (scene), `jumper.ts` (procedural jumper and poses).
- `src/game/` — settings and records (localStorage).
- `src/ui/hud.ts`, `src/ui/menu.ts`, `src/main.ts` (loop, input, camera, hill loading).
