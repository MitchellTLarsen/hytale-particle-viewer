// A bundle stays in the File API. Only the directory and requested resources are read.
let bundle;
const urls = new Map();
const types = { png: 'image/png', ogg: 'audio/ogg', json: 'application/json' };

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
  if (bundle) return JSON.parse(await localFile(path).text());
  return (await servedFile(path)).json();
}

async function servedFile(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

export async function audioBytes(path) {
  const key = 'assets/' + path;
  return (bundle ? localFile(key) : await servedFile(key)).arrayBuffer();
}

export function assetUrl(path) {
  if (!bundle) return 'assets/' + path;
  if (!urls.has(path)) {
    const key = 'assets/' + path;
    // Missing media must never fall back to a network URL.
    const blob = bundle.files.has(key) ? localFile(key) : new Blob();
    urls.set(path, URL.createObjectURL(blob));
  }
  return urls.get(path);
}

export function closeBundle() {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  bundle = undefined;
}
