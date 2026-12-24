import { readDirectory } from './archive.js';
import { buildIndexes } from './archive-index.js';

self.onmessage = async ({ data: file }) => {
  try {
    const { entries, directory } = await readDirectory(file);
    const indexes = await buildIndexes(file, entries);
    const digest = await crypto.subtle.digest('SHA-256', directory);
    const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    self.postMessage({ entries, indexes, fingerprint });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
