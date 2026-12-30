// Vite plugin: serves files from a remote, uncompressed zip with range requests,
// so a zipped OME-Zarr on a server without CORS can be opened without downloading it.
const IDLE_MS = 8000;

async function fetchRange(url, from, to) {
  const abort = new AbortController();
  const stalled = () => abort.abort(new Error("no data from server"));
  let timer = setTimeout(stalled, IDLE_MS);
  try {
    const res = await fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal: abort.signal });
    if (res.status !== 206) throw new Error(`range request failed: HTTP ${res.status}`);
    const parts = [];
    for await (const part of res.body) {
      parts.push(part);
      clearTimeout(timer);
      timer = setTimeout(stalled, IDLE_MS);
    }
    return Buffer.concat(parts);
  } finally {
    clearTimeout(timer);
  }
}

async function range(url, from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchRange(url, from, to);
    } catch (error) {
      if (attempt === 4) throw error;
    }
  }
}

async function readIndex(url) {
  const head = await fetch(url, { method: "HEAD" });
  const size = Number(head.headers.get("content-length"));
  const tail = await range(url, Math.max(0, size - 65600), size - 1);
  const end64 = tail.lastIndexOf(Buffer.from("PK\x06\x06", "latin1"));
  const end = tail.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  const [length, start] =
    end64 >= 0
      ? [Number(tail.readBigUInt64LE(end64 + 40)), Number(tail.readBigUInt64LE(end64 + 48))]
      : [tail.readUInt32LE(end + 12), tail.readUInt32LE(end + 16)];
  const dir = await range(url, start, start + length - 1);
  const files = new Map();
  for (let p = 0; p < dir.length && dir.readUInt32LE(p) === 0x02014b50; ) {
    const method = dir.readUInt16LE(p + 10);
    const [packed, full] = [dir.readUInt32LE(p + 20), dir.readUInt32LE(p + 24)];
    const [nameLen, extraLen, commentLen] = [28, 30, 32].map((o) => dir.readUInt16LE(p + o));
    const file = { method, size: packed, offset: dir.readUInt32LE(p + 42) };
    const extra = p + 46 + nameLen;
    for (let e = extra; e < extra + extraLen; e += 4 + dir.readUInt16LE(e + 2)) {
      if (dir.readUInt16LE(e) !== 1) continue; // zip64 sizes, present only where needed
      let q = e + 4;
      const next = () => Number(dir.readBigUInt64LE((q += 8) - 8));
      if (full === 0xffffffff) next();
      if (packed === 0xffffffff) file.size = next();
      if (file.offset === 0xffffffff) file.offset = next();
    }
    files.set(dir.toString("utf8", p + 46, extra), file);
    p = extra + extraLen + commentLen;
  }
  return files;
}

export function remoteZip({ url, prefix, root }) {
  const index = readIndex(url);
  index.catch(() => {}); // reported per request below
  const cache = new Map();
  const load = async (file) => {
    const header = await range(url, file.offset, file.offset + 29);
    const start = file.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    return file.size === 0 ? Buffer.alloc(0) : range(url, start, start + file.size - 1);
  };
  return {
    name: "remote-zip",
    configureServer(server) {
      server.middlewares.use(prefix, async (req, res) => {
        try {
          const name = root + decodeURIComponent(req.url.split("?")[0]);
          const file = (await index).get(name);
          if (!file) {
            res.statusCode = 404;
            return res.end();
          }
          if (file.method !== 0) throw new Error(`${name} is compressed`);
          if (!cache.has(name)) {
            const loading = load(file);
            loading.catch(() => cache.delete(name));
            cache.set(name, loading);
          }
          res.end(await cache.get(name));
        } catch (error) {
          res.statusCode = 502;
          res.end(String(error));
        }
      });
    },
  };
}
