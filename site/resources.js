import { readMember } from './archive.js';
import { convertPrefab } from './archive-index.js';
import { gameVersion, releaseHistory } from './folder.js';

// Local files stay in the File API. Only indexes and requested resources are read.
let bundle;
let archive;
const urls = new Map();
const types = { png: 'image/png', ogg: 'audio/ogg', json: 'application/json' };

export async function openArchive({ file, server }, previous) {
  const worker = new Worker(new URL('./index-worker.js', import.meta.url), { type: 'module' });
  const indexing = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
    worker.onerror = () => reject(new Error('Could not start the archive reader.'));
    worker.postMessage(file);
  });
  try {
    const [{ entries, indexes, fingerprint }, version] = await Promise.all([indexing, gameVersion(server)]);
    const history = releaseHistory(indexes, version, previous);
    indexes.build = { version, fingerprint };
    indexes.releases = { added: history.added };
    archive = { file, entries, indexes };
    return history;
  } finally {
    worker.terminate();
  }
}

export async function openBundle(file) {
  const header = new DataView(await file.slice(0, 8).arrayBuffer());
  if (header.byteLength !== 8 || header.getUint32(0) !== 0x48545631) {
    throw new Error('Choose a .htviewer bundle made with pack_viewer.py.');
  }
  const length = header.getUint32(4, true);
  if (length > 32 * 1024 * 1024 || length > file.size - 8) throw new Error('Invalid bundle directory.');
  const entries = JSON.parse(await file.slice(8, 8 + length).text());
  const files = new Map();
  let offset = 8 + length;
  for (const [path, size] of entries) {
    if (typeof path !== 'string' || !/^(data|assets)\//.test(path) || path.split('/').includes('..') ||
        files.has(path) || !Number.isSafeInteger(size) || size < 0 || size > file.size - offset) {
      throw new Error('Invalid bundle entry.');
    }
    files.set(path, [offset, offset + size]);
    offset += size;
  }
  if (offset !== file.size || !files.has('data/build.json')) throw new Error('Incomplete viewer bundle.');
  bundle = { file, files };
}

function localFile(path) {
  const range = bundle.files.get(path);
  if (!range) throw new Error(`Missing ${path}`);
  return bundle.file.slice(...range, types[path.split('.').pop()]);
}

export async function loadJson(path) {
  if (archive) {
    const { file, entries, indexes } = archive;
    const key = path.slice(5, -5);
    if (Object.hasOwn(indexes, key)) return indexes[key];
    const prefab = key.startsWith('prefabs/');
    let source;
    if (prefab) source = 'Server/Prefabs/' + key.slice('prefabs/'.length) + '.prefab.json';
    else if (path.startsWith('data/json/')) source = path.slice('data/json/'.length);
    else source = 'Common/' + path.slice('assets/'.length);
    const blob = await readMember(file, entries.get(source));
    const data = JSON.parse(await blob.text());
    return prefab ? convertPrefab(data) : data;
  }
  if (bundle) return JSON.parse(await localFile(path).text());
  return (await servedFile(path)).json();
}

async function servedFile(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

export async function audioBytes(path) {
  if (archive) return (await readMember(archive.file, archive.entries.get('Common/' + path))).arrayBuffer();
  const key = 'assets/' + path;
  return (bundle ? localFile(key) : await servedFile(key)).arrayBuffer();
}

export function assetUrl(path) {
  if (archive) {
    if (!urls.has(path)) {
      const { file, entries } = archive;
      const url = readMember(file, entries.get('Common/' + path))
        .then((blob) => URL.createObjectURL(blob.slice(0, blob.size, types[path.split('.').pop()])));
      urls.set(path, url);
    }
    return urls.get(path);
  }
  if (!bundle) return 'assets/' + path;
  if (!urls.has(path)) {
    const key = 'assets/' + path;
    // Missing media must never fall back to a network URL.
    const blob = bundle.files.has(key) ? localFile(key) : new Blob();
    urls.set(path, URL.createObjectURL(blob));
  }
  return urls.get(path);
}

const pending = new WeakMap();
export function setAsset(element, path) {
  const source = assetUrl(path);
  if (typeof source === 'string') {
    element.src = source;
    return;
  }
  pending.set(element, source);
  source.then((url) => {
    if (pending.get(element) === source) element.src = url;
  }).catch(() => {
    if (pending.get(element) === source) element.dispatchEvent(new Event('error'));
  });
}

export function closeSource() {
  for (const url of urls.values()) Promise.resolve(url).then(URL.revokeObjectURL).catch(() => {});
  urls.clear();
  bundle = undefined;
  archive = undefined;
}
