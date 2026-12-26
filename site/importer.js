import { folderFiles, folderStorage, selectedFiles } from './folder.js';
import { closeSource, openArchive, openBundle } from './resources.js';

const folderGuides = {
  Windows: {
    path: '%APPDATA%\\Hytale\\install\\release\\package\\game\\latest',
    navigation: 'Click the address bar, paste the path and press Enter.',
  },
  macOS: {
    path: '~/Library/Application Support/Hytale/install/release/package/game/latest',
    navigation: 'Press ⌘ Shift G to open Go to Folder, paste the path and press Return.',
  },
  Linux: {
    path: '~/.local/share/Hytale/install/release/package/game/latest',
    navigation: 'Press Ctrl L to edit the location, paste the path and press Enter. If you set XDG_DATA_HOME, use it in place of ~/.local/share.',
  },
};

function setupFolderGuide() {
  const platform = document.getElementById('platform');
  const path = document.getElementById('folder-path');
  const navigation = document.getElementById('folder-navigation');
  const copy = document.getElementById('copy-path');
  const status = document.getElementById('import-status');
  const system = navigator.userAgentData?.platform ?? navigator.platform;
  platform.value = /Mac/.test(system) ? 'macOS' : /Linux/.test(system) ? 'Linux' : 'Windows';
  function update() {
    const guide = folderGuides[platform.value];
    path.textContent = guide.path;
    navigation.textContent = guide.navigation;
    status.textContent = 'You can also drag Assets.zip onto this page.';
  }
  platform.addEventListener('change', update);
  update();
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(path.textContent);
      status.textContent = 'Folder path copied.';
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(path);
      status.textContent = 'Copy the selected path using your keyboard.';
    }
  });
}

export async function showImporter(loadData, startViewer) {
  const panel = document.getElementById('import');
  const archive = document.getElementById('archive');
  const folder = document.getElementById('folder');
  const bundle = document.getElementById('bundle');
  const choose = document.getElementById('choose-folder');
  const open = document.getElementById('choose-bundle');
  const reconnect = document.getElementById('reconnect');
  const forget = document.getElementById('forget-folder');
  const change = document.getElementById('change-bundle');
  const status = document.getElementById('import-status');
  const show = (importing) => {
    panel.hidden = !importing;
    document.getElementById('topbar').hidden = importing;
    document.getElementById('app').hidden = importing;
  };
  setupFolderGuide();
  show(true);
  let saved;
  const storageReady = folderStorage().catch(() => null).then(async (storage) => {
    saved = await storage?.read().catch(() => null);
    return storage;
  });
  let chosen = false;
  const busy = (value) => {
    for (const control of [archive, choose, open, reconnect, forget]) control.disabled = value;
  };

  function importError(error, handle) {
    if (error.name === 'AbortError') return '';
    if (error.name === 'NotFoundError' && handle) {
      return handle.kind === 'file'
        ? 'The saved Assets.zip could not be found. Select it again, or use Forget saved source.'
        : 'The saved folder could not be found. Select it again, or use Forget saved source.';
    }
    return error.message;
  }

  function persistSavedSource(storage, handle, history) {
    if (!storage) return;
    // Native input, drops and directory fallbacks are single-visit. Keep any saved handle.
    if (!handle) {
      if (!saved?.handle) return;
      const nextHistory = history?.version ? history : (saved.history ?? history);
      saved = { handle: saved.handle, history: nextHistory };
      return storage.save(saved);
    }
    // ZIP handles have no server version, so keep an existing folder baseline.
    const nextHistory = handle.kind === 'file' ? (saved?.history ?? history) : (history ?? saved?.history);
    saved = { handle, history: nextHistory };
    return storage.save(saved);
  }

  async function load(source, handle) {
    busy(true);
    status.textContent = 'Reading Hytale assets…';
    try {
      const history = await source();
      await loadData();
      if (handle || history) {
        storageReady.then((storage) => persistSavedSource(storage, handle, history)).catch(() => {});
      }
    } catch (error) {
      closeSource();
      status.textContent = importError(error, handle);
      archive.value = '';
      bundle.value = '';
      folder.value = '';
      busy(false);
      return;
    }
    show(false);
    change.hidden = false;
    // Reload before switching to discard all old model, texture, search and playback caches.
    change.addEventListener('click', () => {
      const url = new URL(location.href);
      url.searchParams.set('choose', '1');
      location.assign(url);
    });
    startViewer();
  }

  function selectArchive(file) {
    if (!file || archive.disabled) return;
    chosen = true;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      status.textContent = 'Choose Assets.zip from your Hytale installation.';
      archive.value = '';
      return;
    }
    // A native file input or drop only provides a File for this visit.
    load(async () => openArchive({ file }));
  }
  async function selectHandle(handle) {
    if (!handle) return;
    await storageReady;
    await load(async () => {
      if (handle.kind !== 'file') return openArchive(await folderFiles(handle), saved?.history);
      const file = await handle.getFile();
      if (!file.name.toLowerCase().endsWith('.zip')) {
        throw new Error('Choose Assets.zip from your Hytale installation.');
      }
      return openArchive({ file });
    }, handle);
  }
  let nativePicker = false;
  archive.addEventListener('click', async (event) => {
    chosen = true;
    status.textContent = 'Choose Assets.zip in the file picker, or drag it onto this page.';
    if (!window.showOpenFilePicker || nativePicker) return;
    event.preventDefault();
    try {
      const [handle] = await window.showOpenFilePicker({
        id: 'hytale-archive',
        types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
      });
      await selectHandle(handle);
    } catch (error) {
      if (error.name === 'AbortError') {
        status.textContent = 'You can also drag Assets.zip onto this page.';
        return;
      }
      nativePicker = true;
      status.textContent = 'Click Open Assets.zip to use the standard file picker, or drag Assets.zip onto this page.';
    }
  });
  archive.addEventListener('cancel', () => {
    status.textContent = 'You can also drag Assets.zip onto this page.';
  });
  archive.addEventListener('change', () => selectArchive(archive.files[0]));
  document.addEventListener('dragover', (event) => {
    if (panel.hidden || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    panel.classList.add('dragging');
  });
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) panel.classList.remove('dragging');
  });
  document.addEventListener('drop', (event) => {
    if (panel.hidden) return;
    event.preventDefault();
    panel.classList.remove('dragging');
    selectArchive(event.dataTransfer.files[0]);
  });

  choose.addEventListener('click', async () => {
    chosen = true;
    if (!window.showDirectoryPicker) return folder.click();
    try {
      await selectHandle(await window.showDirectoryPicker({ mode: 'read', id: 'hytale' }));
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Folder access is unavailable. Choose Open Assets.zip instead.';
    }
  });
  open.addEventListener('click', () => {
    chosen = true;
    bundle.click();
  });
  folder.addEventListener('change', async () => {
    if (!folder.files.length) return;
    chosen = true;
    await storageReady;
    load(() => openArchive(selectedFiles(folder.files), saved?.history));
  });
  bundle.addEventListener('change', () => {
    if (bundle.files.length) load(() => openBundle(bundle.files[0]));
  });
  const url = new URL(location.href);
  const choosing = url.searchParams.has('choose');
  if (choosing) {
    url.searchParams.delete('choose');
    history.replaceState(null, '', url);
  }

  // A slow or blocked IndexedDB request must never delay the picker or intercept a selection.
  const storage = await storageReady;
  forget.hidden = !saved;
  forget.addEventListener('click', async () => {
    chosen = true;
    await storage.clear();
    saved = null;
    reconnect.hidden = forget.hidden = true;
    status.textContent = 'Saved source and release history removed.';
  });
  const handle = saved?.handle;
  if (!handle) return;
  const source = handle.kind === 'file' ? 'Assets.zip' : 'folder';
  reconnect.textContent = `Reconnect ${source}`;
  reconnect.hidden = false;
  reconnect.addEventListener('click', async () => {
    chosen = true;
    if (await handle.requestPermission({ mode: 'read' }).catch(() => 'denied') === 'granted') {
      if (!archive.disabled) await selectHandle(handle);
    } else {
      status.textContent = `Select ${source === 'folder' ? 'the assets folder' : source} again to grant access.`;
    }
  });
  if (!choosing && await handle.queryPermission({ mode: 'read' }).catch(() => 'denied') === 'granted' && !chosen) {
    await selectHandle(handle);
  }
}
