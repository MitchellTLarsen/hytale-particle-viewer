// Browser counterpart of build_site.py. Read JSON once, leaving models, textures, audio
// and prefab bodies in the archive until the viewer actually needs them.
import { readIndexFiles } from './archive.js';

const stem = (path) => path.split('/').pop().replace(/\.[^.]+$/, '');
const modelSuffix = '.blockymodel';
const hints = {
  particle: /System|Particle/, sound: /Sound/, camera: /Camera|Shake|Bobbing/, modelAsset: /Appearance|Model/,
};

function modelIndex(names, pairs, assets) {
  const animations = new Map();
  function inherited(id, key) {
    const visited = new Set();
    while (assets.has(id) && !visited.has(id)) {
      visited.add(id);
      const asset = assets.get(id);
      if (asset[key] != null) return asset[key];
      id = asset.Parent;
    }
  }
  for (const id of [...assets.keys()].sort()) {
    const model = inherited(id, 'Model');
    if (!model) continue;
    for (const [name, set] of Object.entries(inherited(id, 'AnimationSets') ?? {})) {
      const first = set.Animations?.[0];
      if (!first || !names.has('Common/' + first.Animation)) continue;
      if (!animations.has(model)) animations.set(model, new Map());
      const sets = animations.get(model);
      if (!sets.has(name)) sets.set(name, { name, file: first.Animation, speed: first.Speed ?? 1 });
    }
  }
  const images = new Map();
  for (const path of names) {
    if (!path.startsWith('Common/') || !path.endsWith('.png')) continue;
    const file = path.slice(7);
    const folder = file.slice(0, file.lastIndexOf('/'));
    if (!images.has(folder)) images.set(folder, []);
    images.get(folder).push(file);
  }
  const models = [];
  for (const path of names) {
    if (!path.startsWith('Common/') || !path.endsWith(modelSuffix)) continue;
    const file = path.slice(7);
    const folder = file.slice(0, file.lastIndexOf('/'));
    const nearby = images.get(folder) ?? [];
    const name = stem(file);
    let textures = [...(pairs.get(file) ?? [])].sort((a, b) => b[1] - a[1]).map(([texture]) => texture);
    if (!textures.length) {
      textures = nearby.filter((image) => image.split('/').pop().startsWith(name) || image.endsWith('/Texture.png'));
      if (!textures.length) textures = images.get(`${folder}/${name}_Textures`) ?? (nearby.length === 1 ? nearby : []);
    }
    const model = { path: file.slice(0, -modelSuffix.length), textures };
    if (animations.has(file)) model.animations = [...animations.get(file).values()];
    models.push(model);
  }
  return models;
}

function blockIndex(items) {
  const blocks = Object.create(null);
  function blockType(id, depth = 0) {
    const item = items.get(id);
    if (!item || depth > 10) return {};
    return { ...blockType(item.Parent, depth + 1), ...item.BlockType };
  }
  for (const id of items.keys()) {
    const block = blockType(id);
    const type = block.DrawType;
    const first = block.Textures?.[0];
    let faces = null;
    if (first && (type == null || type === 'Cube' || type === 'CubeWithModel')) {
      const pick = (face, group) => first[face] ?? first[group] ?? first.All ?? null;
      faces = [pick('Up', 'UpDown'), pick('Down', 'UpDown'),
        ...['North', 'South', 'East', 'West'].map((face) => pick(face, 'Sides'))];
      if (!faces.some(Boolean)) faces = null;
    }
    const model = type === 'Model' || type === 'CubeWithModel' ? block.CustomModel ?? null : null;
    if (faces || model) {
      blocks[id] = { faces, model, modelTexture: block.CustomModelTexture?.[0]?.Texture ?? null,
        opaque: block.Opacity == null || block.Opacity === 'Solid' };
    }
  }
  return blocks;
}

export function convertPrefab(data) {
  const palette = [], blocks = [], markers = [];
  const lookup = new Map();
  for (const block of data.blocks ?? []) {
    const name = block.name;
    if (!name || name === 'Empty') continue;
    if (!lookup.has(name)) {
      lookup.set(name, palette.length);
      palette.push(name);
    }
    blocks.push(block.x ?? 0, block.y ?? 0, block.z ?? 0, lookup.get(name));
  }
  for (const entity of data.entities ?? []) {
    const name = entity.Components?.SpawnMarkerComponent?.SpawnMarker;
    const position = entity.Components?.Transform?.Position;
    if (typeof name === 'string') {
      markers.push({ name, x: position?.X ?? 0, y: position?.Y ?? 0, z: position?.Z ?? 0 });
    }
  }
  return { palette, blocks, markers };
}

function indexReferences(files, names, known) {
  const sources = [], refs = Object.create(null), assets = [], icons = Object.create(null), entries = [];
  const pairs = new Map(), models = new Map(), items = new Map();
  let seen, strings;
  function add(id, key) {
    if (seen.has(id)) return;
    seen.add(id);
    (refs[id] ??= []).push([sources.length - 1, key]);
  }
  function walk(value, key = '') {
    if (Array.isArray(value)) {
      for (const child of value) walk(child, key);
    } else if (value && typeof value === 'object') {
      const texture = value.Texture ?? value.CustomModelTexture ?? value.GreyscaleTexture;
      const textures = Array.isArray(texture) ? texture.map((entry) => entry?.Texture) : [texture];
      for (const [field, child] of Object.entries(value)) {
        if (typeof child === 'string' && child.endsWith(modelSuffix)) {
          for (const path of textures) {
            if (typeof path !== 'string' || !names.has('Common/' + path)) continue;
            if (!pairs.has(child)) pairs.set(child, new Map());
            const counts = pairs.get(child);
            counts.set(path, (counts.get(path) ?? 0) + 1);
          }
        }
        walk(child, field);
      }
    } else if (typeof value === 'string') {
      if (value.length <= 120) strings.add(value);
      if (value.endsWith(modelSuffix)) add('model:' + value, key);
      else if (value.startsWith('ScreenEffects/')) add('texture:' + value, key);
      for (const kind of Object.keys(hints)) {
        if (known[kind].has(value) && hints[kind].test(key)) add(kind + ':' + value, key);
      }
      if (known.asset.has(value) && (value.includes('_') || /Id$|^(Parent|Reference|Appearance)$/.test(key))) {
        add('asset:' + value, key);
      }
      if (key === 'SignalKeys') add('signal:' + value, key);
    }
  }
  function index(source, data) {
    assets.push(source);
    sources.push(source);
    seen = new Set();
    strings = new Set();
    walk(data);
    if (!seen.size) sources.pop();
    if (strings.size) entries.push([source, [...strings].sort().join('\n')]);
  }
  for (const [path, data] of files) {
    if (path.startsWith('Server/Models/')) models.set(stem(path), data);
    if (path.startsWith('Server/Item/Items/')) items.set(stem(path), data);
    if (path.endsWith('/TriggerVolumeData.json')) {
      for (const [key, volume] of Object.entries(data.Volumes ?? {})) {
        index(path + '#' + (volume.Name || key), volume);
      }
    } else {
      index(path, data);
      if (typeof data.Icon === 'string' && data.Icon.endsWith('.png') && names.has('Common/' + data.Icon)) {
        icons[path] = data.Icon;
      }
    }
  }
  return { references: { sources, refs }, assets: { assets, icons }, search: { entries },
    models: { models: modelIndex(names, pairs, models) }, blocks: blockIndex(items) };
}

export async function buildIndexes(file, directory) {
  const names = new Set([...directory.keys()].sort());
  const systems = [], spawners = [], sounds = [], camera = [], overlays = [], prefabs = [], problems = [];
  const files = new Map(), inputs = [];
  for (const name of names) {
    if (name.startsWith('Common/ScreenEffects/') && name.endsWith('.png')) {
      overlays.push({ id: stem(name), path: name.slice(7, -4), texture: name.slice(7) });
    } else if (name.startsWith('Server/Prefabs/') && name.endsWith('.prefab.json')) {
      const prefab = { path: name.slice('Server/Prefabs/'.length, -'.prefab.json'.length) };
      if (directory.get(name).size > 5000000) prefab.skipped = true;
      prefabs.push(prefab);
    } else if (/^(Server|Cosmetics)\//.test(name) && !/^Server\/(World|HytaleGenerator|Prefabs)\//.test(name)
      && /\.(json|particlesystem|particlespawner)$/.test(name)) {
      inputs.push(name);
    }
  }
  for await (const [name, text] of readIndexFiles(file, directory, inputs)) {
    try {
      files.set(name, JSON.parse(text));
    } catch {
      problems.push(name + ': unreadable JSON');
    }
  }
  const json = new Map();
  for (const name of inputs) {
    const data = files.get(name);
    if (data == null) continue;
    if (name.endsWith('.json')) json.set(name, data);
    const entry = (root) => ({ id: stem(name), path: name.slice(root.length, name.lastIndexOf('.')), data });
    if (name.startsWith('Server/Particles/')) {
      if (name.endsWith('.particlesystem')) systems.push(entry('Server/Particles/'));
      if (name.endsWith('.particlespawner')) spawners.push(entry('Server/Particles/'));
    } else if (name.startsWith('Server/Audio/SoundEvents/')) sounds.push(entry('Server/Audio/SoundEvents/'));
    else if (name.startsWith('Server/Camera/')) camera.push(entry('Server/Camera/'));
  }
  if (!systems.length || !json.size) throw new Error('Choose the Hytale installation containing Assets.zip.');
  const ids = (entries) => new Set(entries.map((entry) => entry.id));
  const known = { particle: ids(systems), sound: ids(sounds), camera: ids(camera),
    modelAsset: new Set([...json.keys()].filter((path) => path.startsWith('Server/Models/')).map(stem)),
    asset: new Set([...json.keys()].map(stem)) };
  const { references, assets, search, models, blocks } = indexReferences(json, names, known);
  return { particles: { systems, spawners, problems }, sounds: { sounds }, screen: { camera, overlays },
    models, references, assets, search, prefabs: { prefabs, blocks } };
}
