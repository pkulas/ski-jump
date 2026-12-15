// Menu screens over the 3D scene: main, training set-up, records, controls, pause.
import type { HillDef } from '../sim/hills';
import type { Settings, WindMode } from '../game/settings';
import { Records, RecordFilter, WIND_BANDS, windBand } from '../game/records';

export type Screen = 'main' | 'training' | 'records' | 'help' | 'pause';

export interface MenuHost {
  settings: Settings;
  records: Records;
  hills: HillDef[];
  gateCount(hill: string): number;
  defaultGate(hill: string): number;
  gateOf(hill: string): number;
  selectHill(id: string): void;
  setGate(gate: number): void;
  changed(): void;
  start(): void;
  resume(): void;
  canResume(): boolean;
}

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtWind = (w: number) => (w > 0 ? '+' : '') + w.toFixed(1).replace('.', ',');
const fmtM = (d: number) => d.toFixed(1).replace('.', ',') + ' m';
const WIND_MODES: { id: WindMode; label: string }[] = [
  { id: 'random', label: 'Losowy' },
  { id: 'calm', label: 'Bez wiatru' },
  { id: 'fixed', label: 'Stały' },
];

export class Menu {
  private el = document.getElementById('menu')!;
  screen: Screen | null = null;
  private filter: RecordFilter = {};

  constructor(private host: MenuHost) {
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!t) return;
      e.preventDefault();
      this.act(t.dataset.act!, t.dataset.v);
    });
    this.el.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'm-wind') {
        this.host.settings.windValue = Number(t.value);
        this.host.changed();
        const o = document.getElementById('m-wind-out');
        if (o) o.textContent = fmtWind(Number(t.value)) + ' m/s';
        this.refreshBest();
      }
    });
    this.el.addEventListener('change', (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.id === 'f-hill') this.filter = { hill: t.value };
      if (t.id === 'f-gate') this.filter.gate = t.value === '' ? undefined : Number(t.value);
      if (t.id === 'f-wind') this.filter.wind = t.value || undefined;
      if (t.id.startsWith('f-')) this.render();
    });
  }

  get isOpen() {
    return this.screen !== null;
  }

  open(s: Screen) {
    this.screen = s;
    if (s === 'records') this.filter = this.configFilter();
    this.el.hidden = false;
    document.body.classList.add('in-menu');
    this.render();
  }

  close() {
    this.screen = null;
    this.el.hidden = true;
    document.body.classList.remove('in-menu');
  }

  /** Esc inside the menu: one level back */
  back() {
    if (this.screen === 'pause') this.host.resume();
    else if (this.screen === 'main') {
      if (this.host.canResume()) this.host.resume();
    } else if (this.screen === 'records') this.open('training');
    else this.open(this.host.canResume() ? 'pause' : 'main');
  }

  /** the record filter for the current training set-up */
  configFilter(): RecordFilter {
    const st = this.host.settings;
    const f: RecordFilter = { hill: st.hill, gate: this.host.gateOf(st.hill) };
    if (st.windMode === 'calm') f.wind = 'calm';
    if (st.windMode === 'fixed') f.wind = windBand(st.windValue).id;
    return f;
  }

  private act(a: string, v?: string) {
    const h = this.host, st = h.settings;
    switch (a) {
      case 'screen':
        this.open(v as Screen);
        break;
      case 'start':
        h.start();
        break;
      case 'resume':
        h.resume();
        break;
      case 'hill':
        h.selectHill(v!);
        this.render();
        break;
      case 'gate': {
        const n = h.gateCount(st.hill);
        h.setGate(Math.max(1, Math.min(n, h.gateOf(st.hill) + Number(v))));
        this.render();
        break;
      }
      case 'gate-default':
        h.setGate(h.defaultGate(st.hill));
        this.render();
        break;
      case 'wind':
        st.windMode = v as WindMode;
        h.changed();
        this.render();
        break;
      case 'records-config':
        this.filter = this.configFilter();
        this.render();
        break;
      case 'records-hill':
        this.filter = { hill: this.filter.hill ?? st.hill };
        this.render();
        break;
    }
  }

  private refreshBest() {
    const el = document.getElementById('m-best');
    if (el) el.innerHTML = this.bestHtml();
  }

  private bestHtml(): string {
    const h = this.host, st = h.settings;
    const f = this.configFilter();
    const cfg = h.records.best(f), all = h.records.best({ hill: st.hill });
    const windTxt = f.wind ? WIND_BANDS.find((b) => b.id === f.wind)!.label : 'każdy wiatr';
    const top = h.records.top(f, 5);
    return `<div><span>Rekord skoczni</span><b>${all ? `${fmtM(all.distance)} <small>(belka ${all.gate}, wiatr ${fmtWind(all.wind)})</small>` : '—'}</b></div>
      <div><span>Najlepsze: belka ${f.gate}, ${esc(windTxt)}</span><b>${cfg ? fmtM(cfg.distance) : '—'}</b></div>
      ${
        top.length
          ? `<ol class="top">${top.map((r) => `<li><b>${fmtM(r.distance)}</b><span>${r.points.toFixed(1)} pkt · wiatr ${fmtWind(r.wind)} · ${esc(r.date)}</span></li>`).join('')}</ol>`
          : '<p class="note">Jeszcze nie ma ustanego skoku w tej konfiguracji.</p>'
      }`;
  }

  /** Training has two tabs: set-up and records */
  private tabs(on: 'training' | 'records'): string {
    return `<div class="tabs" role="tablist">
      <button role="tab" aria-selected="${on === 'training'}" class="${on === 'training' ? 'on' : ''}" data-act="screen" data-v="training">Ustawienia</button>
      <button role="tab" aria-selected="${on === 'records'}" class="${on === 'records' ? 'on' : ''}" data-act="screen" data-v="records">Rekordy</button>
    </div>`;
  }

  private render() {
    const h = this.host, st = h.settings;
    let html = '';
    switch (this.screen) {
      case 'main':
        html = `<h1>Skoki narciarskie</h1>
          <p class="sub">Pojedynczy skok, fizyka z pomiarów w tunelu aerodynamicznym.</p>
          <nav class="big">
            ${h.canResume() ? '<button data-act="resume">Wróć do skoku</button>' : ''}
            <button class="primary" data-act="screen" data-v="training">Trening</button>
            <button data-act="screen" data-v="help">Sterowanie</button>
          </nav>`;
        break;
      case 'pause':
        html = `<h1>Pauza</h1>
          <nav class="big">
            <button class="primary" data-act="resume">Wróć do skoku</button>
            <button data-act="screen" data-v="training">Trening: ustawienia i rekordy</button>
            <button data-act="screen" data-v="main">Menu główne</button>
          </nav>`;
        break;
      case 'training': {
        const n = h.gateCount(st.hill), gate = h.gateOf(st.hill), def = h.defaultGate(st.hill);
        html = `<h1>Trening</h1>${this.tabs('training')}
          <h2>Skocznia</h2>
          <div class="hills">${h.hills
            .map((d) => {
              const best = h.records.best({ hill: d.id });
              return `<button class="hill${d.id === st.hill ? ' on' : ''}" data-act="hill" data-v="${esc(d.id)}">
                <b>${esc(d.spec.name)}</b><span>K ${d.spec.w} · HS ${d.spec.hs}</span>
                <small>${esc(d.source)}${best ? ` · rekord ${fmtM(best.distance)}` : ''}</small></button>`;
            })
            .join('')}</div>
          <h2>Belka</h2>
          <div class="row">
            <div class="stepper"><button data-act="gate" data-v="-1" aria-label="Niższa belka">−</button><output>${gate}</output><button data-act="gate" data-v="1" aria-label="Wyższa belka">+</button></div>
            <span class="note">z ${n} · domyślna ${def}${gate !== def ? ' · <a href="#" data-act="gate-default">przywróć</a>' : ''}</span>
          </div>
          <h2>Wiatr</h2>
          <div class="seg">${WIND_MODES.map((m) => `<button class="${st.windMode === m.id ? 'on' : ''}" data-act="wind" data-v="${m.id}">${m.label}</button>`).join('')}</div>
          ${
            st.windMode === 'fixed'
              ? `<label class="slider">Wiatr wzdłuż zeskoku <output id="m-wind-out">${fmtWind(st.windValue)} m/s</output>
                 <input id="m-wind" type="range" min="-3" max="3" step="0.1" value="${st.windValue}"><span class="ends"><span>w plecy</span><span>pod narty</span></span></label>`
              : `<p class="note">${st.windMode === 'random' ? 'Każdy skok losuje wiatr od −1,5 do +2,0 m/s.' : 'Powietrze bez ruchu.'}</p>`
          }
          <div class="best" id="m-best">${this.bestHtml()}</div>
          <nav class="row"><button class="primary" data-act="start">Skacz</button><button data-act="screen" data-v="${h.canResume() ? 'pause' : 'main'}">Wstecz</button></nav>`;
        break;
      }
      case 'records': {
        const f = this.filter;
        const hill = f.hill ?? st.hill;
        const n = h.gateCount(hill);
        const rows = h.records.top({ ...f, hill }, 20);
        const landing = (l: string) => ({ telemark: 'telemark', twofeet: 'dwie nogi', none: 'bez telemarku', touch: 'podpórka' })[l] ?? l;
        html = `<h1>Trening</h1>${this.tabs('records')}
          <div class="filters">
            <label>Skocznia<select id="f-hill">${h.hills.map((d) => `<option value="${esc(d.id)}"${d.id === hill ? ' selected' : ''}>${esc(d.spec.name)}</option>`).join('')}</select></label>
            <label>Belka<select id="f-gate"><option value="">wszystkie</option>${Array.from({ length: n }, (_, i) => `<option value="${i + 1}"${f.gate === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>
            <label>Wiatr<select id="f-wind"><option value="">każdy</option>${WIND_BANDS.map((b) => `<option value="${b.id}"${f.wind === b.id ? ' selected' : ''}>${esc(b.label)}</option>`).join('')}</select></label>
          </div>
          <p class="note"><a href="#" data-act="records-config">moje ustawienia treningu</a> · <a href="#" data-act="records-hill">cała skocznia</a></p>
          ${
            rows.length
              ? `<div class="scroll"><table><thead><tr><th>#</th><th>Odległość</th><th>Pkt</th><th>Belka</th><th>Wiatr</th><th>Lądowanie</th><th>Data</th></tr></thead><tbody>
                ${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${fmtM(r.distance)}</b></td><td>${r.points.toFixed(1)}</td><td>${r.gate}</td><td>${fmtWind(r.wind)}</td><td>${esc(landing(r.landing))}</td><td>${esc(r.date)}</td></tr>`).join('')}
                </tbody></table></div>`
              : '<p class="empty">Brak ustanych skoków dla tego wyboru.</p>'
          }
          <nav class="row"><button class="primary" data-act="start">Skacz</button><button data-act="screen" data-v="${h.canResume() ? 'pause' : 'main'}">Wstecz</button></nav>`;
        break;
      }
      case 'help':
        html = `<h1>Sterowanie</h1>
          <table class="keys"><tbody>
            <tr><td>Klik / spacja</td><td>start z belki, potem wybicie na progu</td></tr>
            <tr><td>Mysz w górę lub w lewo</td><td>pochylenie do tyłu (w dół lub w prawo: do przodu) — trzymaj znacznik w zielonym</td></tr>
            <tr><td>Lewy przycisk w locie</td><td>telemark — wciśnij tuż przed śniegiem, za wcześnie hamuje</td></tr>
            <tr><td>Prawy, oba naraz lub prawy po lewym</td><td>lądowanie na dwie nogi (bezpieczniej)</td></tr>
            <tr><td>↑ / ↓ na belce</td><td>zmiana belki</td></tr>
            <tr><td>C · kółko myszy</td><td>zmiana kamery · zoom</td></tr>
            <tr><td>I</td><td>odwrócenie myszy</td></tr>
            <tr><td>R</td><td>skok od nowa</td></tr>
            <tr><td>Esc</td><td>pauza i menu</td></tr>
          </tbody></table>
          <nav class="row"><button data-act="screen" data-v="${h.canResume() ? 'pause' : 'main'}">Wstecz</button></nav>`;
        break;
    }
    this.el.innerHTML = `<div class="panel-menu">${html}</div>`;
  }
}
