import type { JumpResult } from '../sim/jump';
import type { Score } from '../sim/scoring';

const $ = (id: string) => document.getElementById(id)!;

const FALL_TEXT: Record<string, string> = {
  backward: 'przewrotka do tyłu',
  forward: 'nurkowanie',
  hard: 'za twarde lądowanie',
  late: 'za późno przygotowane lądowanie',
  nolanding: 'brak przygotowania do lądowania',
};
const TAKEOFF_TEXT = { perfect: 'idealne', early: 'za wcześnie', late: 'spóźnione', none: 'brak wybicia' };

export class Hud {
  private last = { info: '', speed: '', hint: '', msg: '' };

  info(name: string, k: number, hs: number, gate: number, gates: number, wind: number, cam: string, rec: { cfg: number | null; hill: number | null }) {
    const w = Math.abs(wind).toFixed(1);
    const windHtml =
      wind >= 0
        ? `<span class="wind-h"><span class="arrow">↙</span> ${w} m/s pod narty</span>`
        : `<span class="wind-t"><span class="arrow">↗</span> ${w} m/s w plecy</span>`;
    const html = `<div class="head">${name}</div><div class="row"><span>K / HS</span><b>${k} / ${hs}</b></div><div class="row"><span>Belka</span><b>${gate} / ${gates}</b></div><div class="row"><span>Wiatr</span>${windHtml}</div><div class="row rec"><span>Rekord belki i wiatru</span><b>${rec.cfg === null ? '—' : rec.cfg.toFixed(1) + ' m'}</b></div><div class="row"><span>Rekord skoczni</span><b>${rec.hill === null ? '—' : rec.hill.toFixed(1) + ' m'}</b></div><div class="row cam"><span>Kamera</span><span>${cam} <kbd>C</kbd></span></div>`;
    if (html !== this.last.info) $('info').innerHTML = this.last.info = html;
  }

  speed(kmh: number | null, takeoff: number | null) {
    const html = (kmh === null ? '<b>— km/h</b>' : `<b>${kmh.toFixed(1)}</b> km/h`) + (takeoff ? `<div>na progu ${takeoff.toFixed(1)} km/h</div>` : '');
    if (html !== this.last.speed) $('speed').innerHTML = this.last.speed = html;
  }

  hint(text: string) {
    if (text !== this.last.hint) $('hint').textContent = this.last.hint = text;
  }

  flash(text: string) {
    if (text === this.last.msg) return;
    this.last.msg = text;
    const m = $('msg');
    if (text) m.textContent = text;
    m.classList.toggle('on', !!text);
  }

  balance(aoa: number | null, ideal: number) {
    const el = $('balance');
    el.classList.toggle('on', aoa !== null);
    if (aoa === null) return;
    // left = leaning back (large angle of attack), right = leaning forward
    const pct = (a: number) => Math.max(0, Math.min(100, ((60 - a) / 60) * 100));
    const zone = $('zone');
    zone.style.left = pct(ideal + 4) + '%';
    zone.style.width = (8 / 60) * 100 + '%';
    $('mark').style.left = pct(aoa) + '%';
  }

  showResult(r: JumpResult, s: Score, hs: number, rec = '') {
    const el = $('result');
    const fall = r.fall !== 'none';
    const landing = fall ? `Upadek: ${FALL_TEXT[r.fall]}` : r.touch ? 'Lądowanie z podpórką' : r.landing === 'telemark' ? 'Telemark' : r.landing === 'twofeet' ? 'Lądowanie na dwie nogi' : 'Lądowanie bez telemarku';
    el.innerHTML = `
      <h2 class="${fall ? 'fall' : ''}">${r.distance.toFixed(1)} m</h2>
      <div class="sub">${landing}${r.distance > hs ? ' · za HS!' : ''}</div>
      ${rec ? `<div class="rec">${rec}</div>` : ''}
      <table>
        <tr><td>Wybicie</td><td>${TAKEOFF_TEXT[r.takeoff.kind]}${r.takeoff.kind !== 'none' ? ` (${Math.round(r.takeoff.quality * 100)}%)` : ''}</td></tr>
        <tr><td>Prędkość na progu</td><td>${(r.takeoff.speed * 3.6).toFixed(1)} km/h</td></tr>
        <tr><td>Czas lotu · max wysokość</td><td>${r.flightTime.toFixed(2)} s · ${r.maxHeight.toFixed(1)} m</td></tr>
        <tr><td>Lądowanie (e.LH)</td><td>${(r.landingSpeed * 3.6).toFixed(0)} km/h · ${r.eLH.toFixed(2)} m</td></tr>
        <tr><td>Punkty za odległość</td><td>${s.distancePoints.toFixed(1)}</td></tr>
      </table>
      <div>Noty sędziów${s.deductions.length ? ' (' + s.deductions.map((d) => `${d.label} −${d.value}`).join(', ') + ')' : ''}</div>
      <div class="judges">${s.judges.map((j, i) => `<span>${s.struck.includes(i) ? `<s>${j.toFixed(1)}</s>` : j.toFixed(1)}</span>`).join('')}</div>
      <table><tr><td>Noty</td><td>${s.stylePoints.toFixed(1)}</td></tr><tr><td class="total">Razem</td><td class="total">${s.total.toFixed(1)}</td></tr></table>
      <div class="next">Kliknij lub spacja: następny skok · Esc: menu</div>`;
    el.hidden = false;
  }

  hideResult() {
    $('result').hidden = true;
  }
}
