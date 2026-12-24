// Page wiring: loads the data, switches tabs, lists items, shows particle details and runs the preview loop.

import { createAssetsTab } from './assets.js';
import { chips, element, formatNumber } from './dom.js';
import { configureLinks, rawJson } from './links.js';
import { createModelsTab } from './models.js';
import { createPins } from './pins.js';
import { createRelatedPanel } from './related.js';
import { Renderer } from './render.js';
import { assetUrl, closeBundle, loadJson, openBundle } from './resources.js';
import { createPrefabsTab } from './prefabs.js';
import { createScreenTab } from './screen.js';
import { createSearch } from './search.js';
import { SystemInstance } from './sim.js';
import { createSoundsTab } from './sounds.js';

const RESTART_PAUSE = 0.6; // seconds between the end of a one-shot effect and its replay
const HIDDEN_FOLDERS = new Set(['_Test', '_Example']);
const MAX_FRAME_SECONDS = 0.05;
const VIEWER_HEIGHT_KEY = 'viewerHeight';
// Tabs that draw the current particle system behind their own preview.
const PARTICLE_TABS = new Set(['particles', 'screen']);

// Spawner features present in the data that the preview does not reproduce.
const NOT_SIMULATED = [
  [(s) => s.UVMotion, 'UV flow-map distortion (UVMotion)'],
  [(s) => s.RenderMode === 'Distortion', 'Distortion render mode (drawn as a faint grey ghost)'],
  [(s) => s.ParticleCollision, 'block collision (ParticleCollision)'],
  [(s) => s.IntersectionHighlight, 'block intersection highlight'],
  [(s) => s.LightInfluence > 0, 'world lighting (LightInfluence)'],
  [(s) => s.VelocityStretchMultiplier, 'velocity stretch'],
  [(s) => s.Particle?.UseSpriteBlending, 'blending between sprite frames'],
];

const elements = {
  tabs: document.getElementById('tabs'),
  list: document.getElementById('list'),
  search: document.getElementById('search'),
  release: document.getElementById('release'),
  showHidden: document.getElementById('show-hidden'),
  count: document.getElementById('count'),
  viewer: document.getElementById('viewer'),
  canvas: document.getElementById('canvas'),
  overlay: document.getElementById('overlay'),
  details: document.getElementById('details'),
  related: document.getElementById('related'),
  restart: document.getElementById('restart'),
  pause: document.getElementById('pause'),
  speed: document.getElementById('speed'),
  grid: document.getElementById('grid'),
  background: document.getElementById('background'),
  stats: document.getElementById('stats'),
  modelControls: document.getElementById('model-controls'),
  splitter: document.getElementById('splitter'),
};

const state = {
  tabs: {},
  tab: null,
  related: null,
  pins: createPins(),
  selected: {},
  systems: [],
  spawnersById: new Map(),
  problems: [],
  current: null,
  instance: null,
  hiddenGroups: new Set(),
  paused: false,
  speed: 1,
  restartIn: null,
};

let renderer;

// ---------------------------------------------------------------- data

const topFolder = (path) => path.split('/')[0];
const isHiddenFolder = (path) => HIDDEN_FOLDERS.has(topFolder(path));

// Some spawner ids exist twice (usually a real one and a _Test copy); prefer the one in the
// system's own top folder, then any non-test one.
function resolveSpawner(id, systemPath) {
  const candidates = state.spawnersById.get(id) ?? [];
  if (candidates.length <= 1) return candidates[0];
  return (
    candidates.find((c) => topFolder(c.path) === topFolder(systemPath)) ??
    candidates.find((c) => !isHiddenFolder(c.path)) ??
    candidates[0]
  );
}

// A fresh instance of the particle system with this id (a non-test one when ids repeat), or null.
function makeSystem(id) {
  state.systemsById ??= new Map(
    [...state.systems].sort((a, b) => isHiddenFolder(b.path) - isHiddenFolder(a.path)).map((system) => [system.id, system]),
  );
  const system = state.systemsById.get(id);
  return system ? new SystemInstance(system.data, (spawnerId) => resolveSpawner(spawnerId, system.path)?.data) : null;
}

async function loadData() {
  const [data, sounds, screen, models, references, assets, prefabs, build, releases] = await Promise.all([
    ...['particles', 'sounds', 'screen', 'models', 'references', 'assets'].map((name) => loadJson(`data/${name}.json`)),
    loadJson('data/prefabs.json').catch(() => ({ prefabs: [], blocks: {} })),
    loadJson('data/build.json').catch(() => null),
    loadJson('data/releases.json').catch(() => null),
  ]);
  if (build?.version) {
    const heading = document.querySelector('#topbar h1');
    heading.querySelector('span').textContent = build.version;
    heading.title = `Assets.zip SHA-256 ${build.sha256}`;
  }
  state.related = createRelatedPanel(references, elements.related);
  state.systems = data.systems;
  state.problems = data.problems ?? [];
  for (const spawner of data.spawners) {
    if (!state.spawnersById.has(spawner.id)) state.spawnersById.set(spawner.id, []);
    state.spawnersById.get(spawner.id).push(spawner);
  }
  const particles = {
    name: 'particles',
    noun: 'systems',
    showsViewer: true,
    items: state.systems,
    group: (system) => topFolder(system.path),
    select: selectSystem,
  };
  const modelsTab = createModelsTab(models, elements.details, renderer, elements.modelControls, makeSystem);
  for (const tab of [
    particles,
    createSoundsTab(sounds, elements.details),
    createScreenTab(screen, elements.details, elements.overlay),
    modelsTab,
    createAssetsTab(assets, elements.details, modelsTab, showViewer, references),
  ]) {
    state.tabs[tab.name] = tab;
  }
  state.tabs.prefabs = createPrefabsTab(prefabs, elements.details, renderer, state.tabs.assets.lookup);
  const versions = new Set();
  for (const tab of Object.values(state.tabs)) {
    const added = releases?.added?.[tab.name] ?? {};
    for (const item of tab.items) {
      if (!Object.hasOwn(added, item.path)) continue;
      item.release = added[item.path];
      versions.add(item.release);
    }
  }
  for (const version of [...versions].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
    const partial = releases.partial?.includes(version) ? ' (partial)' : '';
    elements.release.add(new Option(`Added in ${version}${partial}`, version));
  }
  elements.release.hidden = versions.size === 0;
  configureLinks(linkTargets());
}

// Maps from strings in the data to the "<tab>:<path>" that shows them (see links.js).
function linkTargets() {
  const { sounds, screen, models, assets } = state.tabs;
  const targets = (tab, items, keyOf) => new Map(items.map((item) => [keyOf(item), `${tab}:${item.path}`]));
  const particles = new Map();
  for (const system of state.systems) {
    if (!particles.has(system.id) || !isHiddenFolder(system.path)) particles.set(system.id, `particles:${system.path}`);
  }
  const files = assets.items.filter((item) => !item.path.includes('#'));
  const assetHashes = new Map();
  for (const item of files) {
    const name = item.path.split('/').pop().replace(/\.json$/, '');
    if (!assetHashes.has(name)) assetHashes.set(name, []);
    assetHashes.get(name).push(`assets:${item.path}`);
  }
  return {
    models: targets('models', models.items, (item) => `${item.path}.blockymodel`),
    overlays: targets('screen', screen.items.filter((item) => item.texture), (item) => item.texture),
    particles,
    sounds: targets('sounds', sounds.items, (item) => item.id),
    screen: targets('screen', screen.items.filter((item) => !item.texture), (item) => item.id),
    assets: assetHashes,
  };
}

// ---------------------------------------------------------------- tabs and list

const itemHash = (tab, item) => `${tab.name}:${encodeURIComponent(item?.path ?? '')}`;

function matchesRelease(item) {
  const release = elements.release.value;
  return !release || (release === 'new' ? Boolean(item.release) : item.release === release);
}

function visibleItems() {
  const query = elements.search.value.trim().toLowerCase();
  return state.tab.items.filter(
    (item) =>
      matchesRelease(item) &&
      (elements.showHidden.checked || !isHiddenFolder(item.path)) && (!query || item.path.toLowerCase().includes(query)),
  );
}

function itemButton(tab, item, selected) {
  const button = document.createElement('button');
  const parts = item.id.split('/');
  if (item.release) {
    const marker = element('span', '✦', 'new-asset');
    marker.title = `Added in ${item.release}`;
    marker.setAttribute('aria-label', marker.title);
    button.append(marker);
  }
  if (item.icon) {
    const icon = element('img', undefined, 'icon');
    icon.loading = 'lazy';
    icon.alt = '';
    icon.src = assetUrl(item.icon);
    button.append(icon);
  }
  button.append(element('span', parts.pop(), 'name'));
  if (parts.length) button.append(element('span', parts.join('/'), 'sub'));
  button.title = item.path;
  button.dataset.path = item.path;
  button.classList.toggle('selected', item === selected);
  button.addEventListener('click', () => (location.hash = itemHash(tab, item)));
  return button;
}

function listGroup(title, buttons, open) {
  const group = document.createElement('details');
  group.open = open;
  group.append(element('summary', title), ...buttons);
  return group;
}

function renderList() {
  const tab = state.tab;
  const items = visibleItems();
  const searching = elements.search.value.trim() !== '' || elements.release.value !== '';
  const selected = state.selected[tab.name];
  const byGroup = new Map();
  for (const item of items) {
    const name = tab.group(item);
    if (!byGroup.has(name)) byGroup.set(name, []);
    byGroup.get(name).push(item);
  }
  const fragment = document.createDocumentFragment();
  const pinnedPaths = state.pins.pinnedIn(tab.name);
  const visible = pinnedPaths.length ? new Map(items.map((item) => [item.path, item])) : null;
  const pinned = pinnedPaths.map((path) => visible.get(path)).filter(Boolean);
  if (pinned.length) {
    const pinnedGroup = listGroup(`★ Pinned (${pinned.length})`, pinned.map((item) => itemButton(tab, item, selected)), true);
    pinnedGroup.classList.add('pinned');
    fragment.append(pinnedGroup);
  }
  for (const [name, groupItems] of byGroup) {
    const open = searching || (selected !== undefined && tab.group(selected) === name);
    fragment.append(listGroup(`${name} (${groupItems.length})`, groupItems.map((item) => itemButton(tab, item, selected)), open));
  }
  elements.list.replaceChildren(fragment);
  if (!items.length) elements.list.append(element('p', 'No matching assets', 'empty-list'));
  elements.count.textContent = `${items.length} of ${tab.items.length} ${tab.noun}`;
}

function markSelected() {
  const path = state.selected[state.tab.name]?.path;
  for (const button of elements.list.querySelectorAll('button')) {
    const selected = button.dataset.path === path;
    button.classList.toggle('selected', selected);
    if (selected) {
      button.parentElement.open = true;
      button.scrollIntoView({ block: 'nearest' });
    }
  }
}

function moveSelection(step) {
  const items = visibleItems();
  if (items.length === 0) return;
  const index = items.indexOf(state.selected[state.tab.name]);
  const next = index < 0 ? (step > 0 ? 0 : items.length - 1) : (index + step + items.length) % items.length;
  location.hash = itemHash(state.tab, items[next]);
}

function showTab(tab) {
  state.tab?.leave?.();
  state.tab = tab;
  document.body.dataset.tab = tab.name;
  for (const button of elements.tabs.querySelectorAll('button')) {
    button.classList.toggle('active', button.dataset.tab === tab.name);
  }
  showViewer(tab.showsViewer);
  renderList();
}

function showViewer(visible) {
  elements.viewer.hidden = !visible;
  elements.splitter.hidden = !visible;
}

// Dragging the bar between the view and the details resizes the view; the height is remembered.
function wireSplitter() {
  const saved = parseFloat(localStorage.getItem(VIEWER_HEIGHT_KEY));
  if (saved > 0) elements.viewer.style.flexBasis = `${saved}px`;
  elements.splitter.addEventListener('pointerdown', (event) => {
    elements.splitter.setPointerCapture(event.pointerId);
    elements.splitter.classList.add('dragging');
  });
  elements.splitter.addEventListener('pointermove', (event) => {
    if (!elements.splitter.hasPointerCapture(event.pointerId)) return;
    const top = elements.viewer.getBoundingClientRect().top;
    const room = elements.viewer.parentElement.getBoundingClientRect().bottom - top;
    const height = Math.min(Math.max(event.clientY - top, 160), room - 80);
    elements.viewer.style.flexBasis = `${height}px`;
    localStorage.setItem(VIEWER_HEIGHT_KEY, String(height));
  });
  elements.splitter.addEventListener('pointerup', () => elements.splitter.classList.remove('dragging'));
}

// A hash is "<tab>:<path>"; a bare path is a particle system, as in links from before the tabs.
function selectFromHash() {
  const [, name, path] = decodeURIComponent(location.hash.slice(1)).match(/^(?:(\w+):)?(.*)$/s);
  const tab = state.tabs[name] ?? state.tabs.particles;
  const item =
    tab.items.find((i) => i.path === path) ?? state.selected[tab.name] ?? tab.items.find((i) => !isHiddenFolder(i.path));
  if (!item) return;
  if (path && !matchesRelease(item)) {
    elements.release.value = '';
    if (tab === state.tab) renderList();
  }
  if (tab !== state.tab) showTab(tab);
  state.selected[tab.name] = item;
  tab.select(item);
  state.pins.decorate(elements.details, `${tab.name}:${item.path}`, () => {
    renderList();
    markSelected();
  });
  if (item.release) {
    elements.details.querySelector('h2')?.append(element('span', `✦ Added in ${item.release}`, 'new-asset'));
  }
  state.related.show(tab.name, item);
  markSelected();
}

// ---------------------------------------------------------------- particle details

function selectSystem(system) {
  state.current = system;
  state.hiddenGroups.clear();
  restart();
  renderDetails();
}

function restart() {
  const system = state.current;
  if (!system) return;
  state.instance = new SystemInstance(system.data, (id) => resolveSpawner(id, system.path)?.data);
  state.instance.groups.forEach((group, index) => (group.hidden = state.hiddenGroups.has(index)));
  state.restartIn = null;
}

function formatRange(range) {
  if (range === undefined || range === null) return '';
  if (typeof range === 'number') return formatNumber(range);
  const min = formatNumber(range.Min ?? 0);
  const max = formatNumber(range.Max ?? 0);
  return min === max ? min : `${min} to ${max}`;
}

function renderDetails() {
  const system = state.current;
  const data = system.data;
  const panel = elements.details;
  panel.replaceChildren();
  panel.append(element('h2', system.id), element('p', `Server/Particles/${system.path}.particlesystem`, 'path'));

  const lifeSpan = data.LifeSpan > 0 ? `${data.LifeSpan} s` : 'unlimited';
  const facts = [`System life: ${lifeSpan}`, `Spawners: ${(data.Spawners ?? []).length}`];
  if (data.IsImportant) facts.push('Important');
  panel.append(chips(facts));
  if (data.$Comment) panel.append(element('p', `Comment: ${data.$Comment}`, 'comment'));

  const groups = (data.Spawners ?? []).map((group) => ({ group, spawner: resolveSpawner(group.SpawnerId, system.path) }));
  const missing = new Set();
  for (const { spawner } of groups) {
    for (const [test, label] of NOT_SIMULATED) if (spawner && test(spawner.data)) missing.add(label);
  }
  const problems = state.problems.filter((problem) => problem.startsWith(system.path + ':'));
  if (missing.size || problems.length) {
    const notes = element('div', undefined, 'notes');
    if (missing.size) notes.append(element('p', `Not simulated here: ${[...missing].join(', ')}.`));
    for (const problem of problems) notes.append(element('p', `Data problem: ${problem}`));
    panel.append(notes);
  }

  panel.append(spawnerTable(groups));

  const spawners = [...new Set(groups.map((g) => g.spawner).filter(Boolean))];
  panel.append(
    rawJson([
      [`${system.id}.particlesystem`, data],
      ...spawners.map((spawner) => [`${spawner.path}.particlespawner`, spawner.data]),
    ]),
  );
}

function spawnerTable(groups) {
  const table = element('table');
  const head = element('tr');
  for (const title of ['Show', 'Spawner', 'Texture', 'Render', 'Facing', 'Particle life (s)', 'Rate', 'Burst', 'Delay (s)']) {
    head.append(element('th', title));
  }
  table.append(head);
  groups.forEach(({ group, spawner }, index) => {
    const row = element('tr');
    const toggle = element('input');
    toggle.type = 'checkbox';
    toggle.checked = !state.hiddenGroups.has(index);
    toggle.addEventListener('change', () => {
      if (toggle.checked) state.hiddenGroups.delete(index);
      else state.hiddenGroups.add(index);
      if (state.instance) state.instance.groups[index].hidden = !toggle.checked;
    });
    const showCell = element('td');
    showCell.append(toggle);
    row.append(showCell);

    const nameCell = element('td', group.SpawnerId, 'name');
    nameCell.title = spawner ? spawner.path : 'Spawner not found';
    if (!spawner) nameCell.classList.add('missing');
    row.append(nameCell);

    const s = spawner?.data ?? {};
    const textureCell = element('td');
    if (s.Particle?.Texture) {
      const image = element('img', undefined, 'thumb');
      image.src = assetUrl(s.Particle.Texture);
      image.title = s.Particle.Texture;
      image.alt = '';
      textureCell.append(image);
    }
    row.append(textureCell);
    row.append(
      element('td', s.RenderMode ?? 'BlendLinear'),
      element('td', s.ParticleRotationInfluence ?? 'None'),
      element('td', formatRange(s.ParticleLifeSpan)),
      element('td', formatRange(s.SpawnRate)),
      element('td', s.SpawnBurst ? `yes${s.WaveDelay ? `, every ${formatRange(s.WaveDelay)} s` : ''}` : 'no'),
      element('td', group.StartDelay ? String(group.StartDelay) : ''),
    );
    table.append(row);
  });
  return table;
}

// ---------------------------------------------------------------- controls and loop

function restartAll() {
  restart();
  for (const tab of Object.values(state.tabs)) tab.restart?.();
}

function wireControls() {
  for (const button of elements.tabs.querySelectorAll('button')) {
    const tab = state.tabs[button.dataset.tab];
    button.addEventListener('click', () => {
      const selected = state.selected[tab.name];
      const item = selected && matchesRelease(selected) ? selected : tab.items.find(matchesRelease);
      location.hash = itemHash(tab, item);
    });
  }
  elements.search.addEventListener('input', renderList);
  elements.release.addEventListener('change', renderList);
  elements.showHidden.addEventListener('change', renderList);
  elements.restart.addEventListener('click', restartAll);
  elements.pause.addEventListener('click', togglePause);
  elements.speed.addEventListener('change', () => (state.speed = parseFloat(elements.speed.value)));
  elements.grid.addEventListener('change', () => (renderer.showGrid = elements.grid.checked));
  elements.background.addEventListener('input', () => {
    const value = parseInt(elements.background.value.slice(1), 16);
    renderer.background = [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
  });
  window.addEventListener('hashchange', selectFromHash);
  document.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (event.key === ' ') togglePause();
    else if (event.key === 'r') restartAll();
    else if (event.key === 'ArrowDown') moveSelection(1);
    else if (event.key === 'ArrowUp') moveSelection(-1);
    else return;
    event.preventDefault();
  });
  wireCamera();
  wireSplitter();
}

function togglePause() {
  state.paused = !state.paused;
  elements.pause.textContent = state.paused ? 'Play' : 'Pause';
}

// Drag to orbit, shift-drag or right-drag to pan, wheel to zoom, double-click to reset.
function wireCamera() {
  const canvas = elements.canvas;
  const camera = renderer.camera;
  const home = { ...camera, target: [...camera.target] };
  let drag = null;
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    drag = { x: event.clientX, y: event.clientY, pan: event.shiftKey || event.button === 2 };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.pan) {
      const step = camera.distance * 0.002;
      const yaw = (camera.yaw * Math.PI) / 180;
      camera.target[0] -= Math.cos(yaw) * dx * step;
      camera.target[2] += Math.sin(yaw) * dx * step;
      camera.target[1] += dy * step;
    } else {
      camera.yaw -= dx * 0.4;
      camera.pitch = Math.min(89, Math.max(-89, camera.pitch + dy * 0.4));
    }
  });
  canvas.addEventListener('pointerup', () => (drag = null));
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      camera.distance = Math.min(80, Math.max(0.5, camera.distance * Math.exp(event.deltaY * 0.001)));
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', () => Object.assign(camera, { ...home, target: [...home.target] }));
}

function startLoop() {
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min((now - last) / 1000, MAX_FRAME_SECONDS) * state.speed;
    last = now;
    const instance = state.instance;
    if (instance && !state.paused) {
      instance.step(dt);
      if (instance.finished) {
        state.restartIn ??= RESTART_PAUSE;
        state.restartIn -= dt;
        if (state.restartIn <= 0) restart();
      }
    }
    if (!state.paused) for (const tab of Object.values(state.tabs)) tab.step?.(dt);
    renderer.shake = state.tabs.screen.cameraShake();
    const particles = PARTICLE_TABS.has(state.tab.name) ? state.instance : null;
    renderer.draw([...(particles ? [particles] : []), ...state.tabs.models.systems()]);
    elements.stats.textContent = particles ? `${particles.particleCount} particles, ${particles.age.toFixed(1)} s` : '';
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function showError(message) {
  elements.details.replaceChildren(element('p', message, 'error'));
}

function showImporter() {
  const panel = document.getElementById('import');
  const input = document.getElementById('bundle');
  const choose = document.getElementById('choose-bundle');
  const status = document.getElementById('import-status');
  const change = document.getElementById('change-bundle');
  const show = (importing) => {
    panel.hidden = !importing;
    document.getElementById('topbar').hidden = importing;
    document.getElementById('app').hidden = importing;
  };
  show(true);
  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    choose.disabled = true;
    status.textContent = 'Opening bundle…';
    try {
      await openBundle(file);
      await loadData();
    } catch (error) {
      closeBundle();
      status.textContent = `Could not open the bundle. ${error.message}`;
      input.value = '';
      choose.disabled = false;
      return;
    }
    show(false);
    change.hidden = false;
    // A fresh page clears model, texture, search and playback caches together.
    change.addEventListener('click', () => location.reload());
    startViewer();
  });
}

async function main() {
  try {
    renderer = new Renderer(elements.canvas);
  } catch (error) {
    showError(`Could not start WebGL: ${error.message}`);
    return;
  }
  if (document.body.dataset.source === 'bundle' || location.hostname.endsWith('.github.io')) return showImporter();
  try {
    await loadData();
  } catch {
    return showImporter();
  }
  startViewer();
}

function startViewer() {
  wireControls();
  createSearch(document.getElementById('search-all'), document.getElementById('search-results'), Object.values(state.tabs));
  selectFromHash();
  startLoop();
}

main();
