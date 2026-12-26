import { readDirectory, readMember } from './archive.js';

// Only look in the selected folder and known launcher layouts. Never scan the disk.
const layouts = ['', 'latest/', 'game/latest/', 'package/game/latest/', 'release/package/game/latest/',
  'install/release/package/game/latest/'];
const missing = 'Choose the Hytale game folder containing Assets.zip.';

export async function folderFiles(handle) {
  for (const prefix of layouts) {
    try {
      let folder = handle;
      for (const part of prefix.split('/').filter(Boolean)) folder = await folder.getDirectoryHandle(part);
      const file = await (await folder.getFileHandle('Assets.zip')).getFile();
      const server = await folder.getDirectoryHandle('Server')
        .then((dir) => dir.getFileHandle('HytaleServer.jar')).then((jar) => jar.getFile()).catch(() => null);
      return { file, server };
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
    }
  }
  throw new Error(missing);
}

export function selectedFiles(files) {
  const paths = new Map(Array.from(files, (file) => [file.webkitRelativePath.split('/').slice(1).join('/'), file]));
  for (const prefix of layouts) {
    const file = paths.get(prefix + 'Assets.zip');
    if (file) return { file, server: paths.get(prefix + 'Server/HytaleServer.jar') };
  }
  throw new Error(missing);
}

export async function gameVersion(server) {
  if (!server) return null;
  try {
    const { entries } = await readDirectory(server);
    const manifest = await readMember(server, entries.get('META-INF/MANIFEST.MF'));
    const text = (await manifest.text()).replace(/\r?\n /g, '');
    return text.match(/^Implementation-Version: (.+)$/m)?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

// Save a read-only file or folder handle and a small path baseline. Media is never persisted.
export async function folderStorage() {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('hytale-viewer', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('folder');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  function use(mode, operation) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('folder', mode);
      const request = operation(transaction.objectStore('folder'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }
  return {
    read: () => use('readonly', (store) => store.get('current')),
    save: (value) => use('readwrite', (store) => store.put(value, 'current')),
    clear: () => use('readwrite', (store) => store.clear()),
  };
}

export function releaseHistory(indexes, version, previous) {
  const paths = {
    particles: indexes.particles.systems.map((item) => item.path),
    sounds: indexes.sounds.sounds.map((item) => item.path),
    screen: [...indexes.screen.camera, ...indexes.screen.overlays]
      .filter((item) => !item.path.startsWith('CameraEffect/')).map((item) => item.path),
    models: indexes.models.models.map((item) => item.path),
    assets: indexes.assets.assets,
    prefabs: indexes.prefabs.prefabs.map((item) => item.path),
  };
  const series = (value) => value?.split('.').slice(0, 2).join('.');
  const sameSeries = series(version) === series(previous?.version);
  const added = {};
  for (const [tab, current] of Object.entries(paths)) {
    if (!version || !previous?.paths?.[tab]) continue;
    const before = new Set(previous.paths[tab]);
    const known = sameSeries ? previous.added[tab] : {};
    const marks = Object.create(null);
    for (const path of current) {
      if (!before.has(path)) marks[path] = version;
      else if (Object.hasOwn(known ?? {}, path)) marks[path] = known[path];
    }
    if (Object.keys(marks).length) added[tab] = marks;
  }
  return { version, paths, added };
}
