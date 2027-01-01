import type { App } from '../app';
import { EXHIBITS, exhibit } from '../models/catalog';
import type { ParamSpec } from '../models/types';
import { colormap, THEMES } from '../render/themes';
import { encodeState, SPEEDS } from '../state';
import { button, byId, press } from './dom';
import { MatrixGrid } from './matrix';
import { PhaseMapView } from './phaseMap';

const STATS_MS = 250;
const SPEED_LABELS = ['¼×', '½×', '1×', '2×', '4×'];

const decimals = (step: number) => (String(step).split('.')[1] ?? '').length;
const percent = (share: number) => `${Math.round(share * 100)}%`;

interface Slider {
  spec: ParamSpec;
  input: HTMLInputElement;
  output: HTMLOutputElement;
}

/** Connects the page's controls to the app and keeps them in step with its state. */
export class Panel {
  private readonly exhibitButtons = EXHIBITS.map((e) => button(e.name, () => this.app.openPreset(e.id)));
  private readonly speedButtons = SPEEDS.map((s, i) => button(SPEED_LABELS[i]!, () => this.app.setSpeed(s)));
  private readonly themeButtons = THEMES.map((t) => button(t.name, () => this.app.setTheme(t.id)));
  private readonly matrix: MatrixGrid;
  private readonly phase: PhaseMapView;
  private presetButtons: HTMLButtonElement[] = [];
  private toolButtons: HTMLButtonElement[] = [];
  private sliders: Slider[] = [];
  private shown: string | null = null;
  private nextStats = 0;
  private hashTimer = 0;

  constructor(private readonly app: App) {
    byId('exhibits').append(...this.exhibitButtons);
    byId('speeds').append(...this.speedButtons);
    for (const [i, theme] of THEMES.entries()) {
      const swatch = document.createElement('i');
      const colors = colormap(theme.stops, 9);
      swatch.style.background = `linear-gradient(90deg, ${Array.from({ length: 9 }, (_, k) => `rgb(${colors.subarray(k * 4, k * 4 + 3).join(' ')})`).join(', ')})`;
      this.themeButtons[i]!.prepend(swatch);
    }
    byId('themes').append(...this.themeButtons);
    this.matrix = new MatrixGrid(byId('matrix'), app);
    this.phase = new PhaseMapView(byId<HTMLCanvasElement>('phase-map'), app);

    const actions: Record<string, () => void> = {
      pause: () => app.setPaused(!app.paused),
      step: () => app.stepOnce(),
      reseed: () => app.reseed(),
      clear: () => app.clear(),
      mutate: () => app.mutate(),
      share: () => void this.share(),
      export: () => this.export(),
    };
    for (const [id, action] of Object.entries(actions)) byId(id).addEventListener('click', action);
    const count = byId<HTMLSelectElement>('count');
    count.addEventListener('change', () => app.setCount(Number(count.value)));

    const keys: Record<string, () => void> = {
      ' ': actions.pause!,
      '.': actions.step!,
      r: actions.reseed!,
      c: actions.clear!,
      s: actions.export!,
      m: () => app.state.engine === 'particles' && app.mutate(),
    };
    for (const [i, e] of EXHIBITS.entries()) keys[String(i + 1)] = () => app.openPreset(e.id);
    addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || target.closest('input, select')) return;
      if (e.key === ' ' && target.closest('button, a')) return;
      const action = keys[e.key.toLowerCase()];
      if (!action) return;
      e.preventDefault();
      action();
    });

    app.onChange = () => this.show();
    this.show();
  }

  /** Builds the controls that differ between exhibits. */
  private build(): void {
    const { app } = this;
    const current = exhibit(app.state.engine);
    this.shown = current.id;
    byId('title').textContent = current.name;
    byId('subtitle').textContent = current.subtitle;
    byId('tool-hint').textContent = current.toolHint;
    byId('s-engine').textContent = current.name;
    byId('s-unit').textContent = current.unit;
    byId('phase').hidden = current.id !== 'grayscott';
    byId('forces').hidden = current.id !== 'particles';
    byId('clear').textContent = current.id === 'particles' ? 'Zero forces' : 'Clear';

    this.presetButtons = current.presets.map((p) => button(p.name, () => app.openPreset(current.id, p.id)));
    byId('presets').replaceChildren(...this.presetButtons);
    this.toolButtons = current.tools.map((name, i) => button(name, () => app.setTool(i)));
    byId('tools').replaceChildren(...this.toolButtons);

    this.sliders = current.params.map((spec) => {
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', id: `param-${spec.key}`, min: spec.min, max: spec.max, step: spec.step });
      input.addEventListener('input', () => app.setParam(spec.key, Number(input.value)));
      const output = document.createElement('output');
      output.htmlFor.add(input.id);
      return { spec, input, output };
    });
    byId('params').replaceChildren(
      ...this.sliders.map(({ spec, input, output }) => {
        const field = document.createElement('div');
        field.className = 'field';
        const label = document.createElement('label');
        label.htmlFor = input.id;
        label.textContent = spec.label;
        field.append(label, output, input);
        return field;
      }),
    );

    byId('count-field').hidden = current.counts.length === 0;
    byId('count-label').textContent = current.unit;
    byId('count').replaceChildren(
      new Option('Auto', '0'),
      ...current.counts.map((n) => new Option(n.toLocaleString('en-US'), String(n))),
    );
  }

  private show(): void {
    const { state, paused, tool, theme } = this.app;
    if (this.shown !== state.engine) this.build();
    const current = exhibit(state.engine);
    for (const [i, e] of EXHIBITS.entries()) press(this.exhibitButtons[i]!, e.id === state.engine);
    for (const [i, p] of current.presets.entries()) press(this.presetButtons[i]!, p.id === state.preset);
    for (const [i, s] of SPEEDS.entries()) press(this.speedButtons[i]!, s === state.speed);
    for (const [i, t] of THEMES.entries()) press(this.themeButtons[i]!, t.id === state.theme);
    for (const [i, b] of this.toolButtons.entries()) press(b, i === tool);
    byId('note').textContent = current.presets.find((p) => p.id === state.preset)!.note;
    byId('pause').textContent = paused ? 'Play' : 'Pause';
    byId<HTMLSelectElement>('count').value = String(state.count);
    for (const { spec, input, output } of this.sliders) {
      const value = state.params[spec.key]!;
      input.value = String(value);
      output.textContent = value.toFixed(decimals(spec.step)) + (spec.unit === '°' ? '°' : spec.unit ? ` ${spec.unit}` : '');
    }
    this.matrix.show(state.matrix, theme.species);
    document.documentElement.style.setProperty('--accent', theme.accent);

    // Browsers limit how often a page may change its address, and dragging changes the state constantly.
    clearTimeout(this.hashTimer);
    this.hashTimer = window.setTimeout(() => history.replaceState(null, '', `#${encodeState(this.app.state)}`), 250);
  }

  /** Call once per frame. */
  tick(now: number): void {
    const { app } = this;
    if (app.state.engine === 'grayscott') this.phase.update(now, app.theme);
    if (now < this.nextStats) return;
    this.nextStats = now + STATS_MS;
    byId('s-population').textContent = app.engine.population.toLocaleString('en-US');
    byId('s-steps').textContent = app.engine.steps.toLocaleString('en-US');
    byId('s-entropy').textContent = percent(app.stats.entropy);
    byId('s-activity').textContent = percent(app.stats.activity);
    byId('s-fps').textContent = String(Math.round(app.stats.fps));
  }

  private say(text: string): void {
    byId('message').textContent = text;
  }

  private async share(): Promise<void> {
    const url = new URL(location.href);
    url.hash = encodeState(this.app.state);
    history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url.href);
      this.say('Link copied. It holds the settings, not painted cells.');
    } catch {
      this.say('The browser blocked the clipboard. Copy the link from the address bar.');
    }
  }

  private export(): void {
    const image = this.app.capture();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.putImageData(image, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return this.say('The browser could not encode the picture.');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `biogenesis-${this.app.state.engine}-${this.app.state.preset}-${image.width}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      this.say(`Saved ${image.width} × ${image.height} pixels.`);
    }, 'image/png');
  }
}
