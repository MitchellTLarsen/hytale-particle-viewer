import { folderFiles, folderStorage, selectedFiles } from './folder.js';
import { closeSource, openArchive, openBundle } from './resources.js';

export async function showImporter(loadData, startViewer) {
  const panel = document.getElementById('import');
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
  show(true);
  const storage = await folderStorage().catch(() => null);
  let saved = await storage?.read().catch(() => null);
  const busy = (value) => {
    for (const button of [choose, open, reconnect, forget]) button.disabled = value;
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

  async function selectFolder(handle) {
    if (!handle) return;
    await load(async () => openArchive(await folderFiles(handle), saved?.history), handle);
  }
  choose.addEventListener('click', async () => {
    if (!window.showDirectoryPicker) return folder.click();
    try {
      await selectFolder(await window.showDirectoryPicker({ mode: 'read', id: 'hytale' }));
    } catch (error) {
      if (error.name !== 'AbortError') {
        status.textContent = 'Choose your folder using the browser file picker.';
        folder.click();
      }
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
