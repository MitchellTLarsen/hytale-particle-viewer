// Read only the ZIP directory and the members the viewer needs. Offsets are unsigned,
// including for the 4 GB launcher archive. The directory also identifies changed builds.
const decoder = new TextDecoder();
const invalid = () => new Error('Invalid or incomplete ZIP archive.');
const view = async (file, start, length) => new DataView(await file.slice(start, start + length).arrayBuffer());

export async function readDirectory(file) {
  const tail = await view(file, Math.max(0, file.size - 65557), 65557);
  let end = tail.byteLength - 22;
  while (end >= 0 && (tail.getUint32(end, true) !== 0x06054b50 ||
    end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)) end--;
  if (end < 0 || tail.getUint16(end + 4, true)) throw invalid();
  let offset = tail.getUint32(end + 16, true);
  let length = tail.getUint32(end + 12, true);
  if (offset === 0xffffffff || length === 0xffffffff) {
    if (end < 20 || tail.getUint32(end - 20, true) !== 0x07064b50) throw invalid();
    const record = await view(file, Number(tail.getBigUint64(end - 12, true)), 56);
    if (record.getUint32(0, true) !== 0x06064b50) throw invalid();
    offset = Number(record.getBigUint64(48, true));
    length = Number(record.getBigUint64(40, true));
  }
  if (length > 64 * 1024 * 1024 || offset + length > file.size) throw invalid();
  const directory = await view(file, offset, length);
  const entries = new Map();
  for (let pos = 0; pos < length;) {
    if (pos + 46 > length || directory.getUint32(pos, true) !== 0x02014b50) throw invalid();
    const nameSize = directory.getUint16(pos + 28, true);
    const extraSize = directory.getUint16(pos + 30, true);
    const next = pos + 46 + nameSize + extraSize + directory.getUint16(pos + 32, true);
    if (next > length || directory.getUint16(pos + 8, true) & 1) throw invalid();
    const name = decoder.decode(new Uint8Array(directory.buffer, pos + 46, nameSize));
    const entry = {
      method: directory.getUint16(pos + 10, true),
      compressed: directory.getUint32(pos + 20, true),
      size: directory.getUint32(pos + 24, true),
      offset: directory.getUint32(pos + 42, true),
    };
    if (entry.offset === 0xffffffff || entry.size === 0xffffffff || entry.compressed === 0xffffffff) {
      let extra = pos + 46 + nameSize;
      const limit = extra + extraSize;
      while (extra + 4 <= limit && directory.getUint16(extra, true) !== 1) {
        extra += 4 + directory.getUint16(extra + 2, true);
      }
      extra += 4;
      for (const field of ['size', 'compressed', 'offset']) {
        if (entry[field] !== 0xffffffff) continue;
        if (extra + 8 > limit) throw invalid();
        entry[field] = Number(directory.getBigUint64(extra, true));
        extra += 8;
      }
    }
    if (entry.offset + entry.compressed > offset || entry.size > 128 * 1024 * 1024) throw invalid();
    if (!name.endsWith('/') && !name.split('/').includes('..')) entries.set(name, entry);
    pos = next;
  }
  return { entries, directory: directory.buffer };
}

function dataOffset(header, pos = 0) {
  if (header.getUint32(pos, true) !== 0x04034b50) throw invalid();
  return 30 + header.getUint16(pos + 26, true) + header.getUint16(pos + 28, true);
}

async function unpack(entry, bytes) {
  if (entry.method === 0 && bytes.size === entry.size) return bytes;
  if (entry.method !== 8) throw new Error('Unsupported ZIP compression.');
  const reader = bytes.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > entry.size) {
      await reader.cancel();
      throw invalid();
    }
    chunks.push(value);
  }
  if (total !== entry.size) throw invalid();
  return new Blob(chunks);
}

export async function readMember(file, entry) {
  if (!entry) throw new Error('Missing asset in archive.');
  const header = await view(file, entry.offset, 30);
  const start = entry.offset + dataOffset(header);
  return unpack(entry, file.slice(start, start + entry.compressed));
}

// Adjacent small JSON files are read in batches to avoid thousands of disk operations.
export async function* readIndexFiles(file, entries, names) {
  let chunk;
  let start = 0;
  for (const name of [...names].sort((a, b) => entries.get(a).offset - entries.get(b).offset)) {
    const entry = entries.get(name);
    if (!chunk || entry.offset < start || entry.offset + 30 > start + chunk.byteLength) {
      start = entry.offset;
      chunk = await view(file, start, 1024 * 1024);
    }
    const pos = entry.offset - start;
    const data = pos + dataOffset(chunk, pos);
    if (entry.method === 0 && data + entry.size <= chunk.byteLength && entry.size === entry.compressed) {
      yield [name, decoder.decode(new Uint8Array(chunk.buffer, data, entry.size))];
    } else {
      yield [name, await (await readMember(file, entry)).text()];
    }
  }
}
