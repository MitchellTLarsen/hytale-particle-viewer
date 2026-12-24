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
    status.textContent = '';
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
  const openZip = document.getElementById('choose-archive');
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
  const storage = await folderStorage().catch(() => null);
  let saved = await storage?.read().catch(() => null);
  const busy = (value) => {
    for (const button of [openZip, choose, open, reconnect, forget]) button.disabled = value;
  };

  async function load(source, handle) {
    busy(true);
    status.textContent = 'Reading Hytale assets…';
    try {
      const history = await source();
      await loadData();
      if (history) await storage?.save({ handle, history }).catch(() => {});
    } catch (error) {
      closeSource();
      status.textContent = error.name === 'AbortError' ? '' : error.message;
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

  openZip.addEventListener('click', () => archive.click());
  archive.addEventListener('change', () => {
    const file = archive.files[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      status.textContent = 'Choose Assets.zip from your Hytale installation.';
      archive.value = '';
      return;
    }
    // A single file grants no access to the server manifest. Leave saved folder history intact.
    load(async () => { await openArchive({ file }); });
  });

  async function selectFolder(handle) {
    if (!handle) return;
    await load(async () => openArchive(await folderFiles(handle), saved?.history), handle);
  }
  choose.addEventListener('click', async () => {
    if (!window.showDirectoryPicker) return folder.click();
    try {
      await selectFolder(await window.showDirectoryPicker({ mode: 'read', id: 'hytale' }));
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Folder access is unavailable. Choose Open Assets.zip instead.';
    }
  });
  open.addEventListener('click', () => bundle.click());
  folder.addEventListener('change', () => {
    if (folder.files.length) load(() => openArchive(selectedFiles(folder.files), saved?.history));
  });
  bundle.addEventListener('change', () => {
    if (bundle.files.length) load(() => openBundle(bundle.files[0]));
  });
  forget.hidden = !saved;
  forget.addEventListener('click', async () => {
    await storage.clear();
    saved = null;
    reconnect.hidden = forget.hidden = true;
    status.textContent = 'Saved folder and release history removed.';
  });
  const url = new URL(location.href);
  const choosing = url.searchParams.has('choose');
  if (choosing) {
    url.searchParams.delete('choose');
    history.replaceState(null, '', url);
  }
  const handle = saved?.handle;
  if (!handle) return;
  reconnect.hidden = false;
  reconnect.addEventListener('click', async () => {
    if (await handle.requestPermission({ mode: 'read' }).catch(() => 'denied') === 'granted') {
      await selectFolder(handle);
    } else {
      status.textContent = 'Select the assets folder again to grant access.';
    }
  });
  if (!choosing && await handle.queryPermission({ mode: 'read' }).catch(() => 'denied') === 'granted') {
    await selectFolder(handle);
  }
}
