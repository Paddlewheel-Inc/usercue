import { closeSync, fstatSync, openSync, readSync, renameSync, rmSync, writeSync } from "node:fs";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export interface ZipFile {
  name: string;
  data: Uint8Array;
}

export interface ZipSource {
  name: string;
  read: () => Uint8Array | Promise<Uint8Array>;
  saveTo?: (path: string) => void | Promise<void>;
  path?: string;
}

export interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

export interface ByteSource {
  size: number;
  read: (offset: number, length: number) => Buffer;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8_FLAG = 0x0800;
const UINT32 = 0xffffffff;

export class ZipError extends Error {}

export function isZip(data: Uint8Array): boolean {
  return data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 3 && data[3] === 4;
}

interface EntryMeta {
  name: Buffer;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
}

function encodeHeaders(meta: EntryMeta, offset: number) {
  const end = offset + 30 + meta.name.length + meta.compressedSize;
  if (end > UINT32) throw new ZipError("The backup is too large for a zip archive.");
  const header = Buffer.alloc(30);
  header.writeUInt32LE(LOCAL, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(UTF8_FLAG, 6);
  header.writeUInt16LE(meta.method, 8);
  header.writeUInt32LE(meta.crc, 14);
  header.writeUInt32LE(meta.compressedSize, 18);
  header.writeUInt32LE(meta.size, 22);
  header.writeUInt16LE(meta.name.length, 26);

  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(CENTRAL, 0);
  entry.writeUInt16LE(20, 4);
  entry.writeUInt16LE(20, 6);
  entry.writeUInt16LE(UTF8_FLAG, 8);
  entry.writeUInt16LE(meta.method, 10);
  entry.writeUInt32LE(meta.crc, 16);
  entry.writeUInt32LE(meta.compressedSize, 20);
  entry.writeUInt32LE(meta.size, 24);
  entry.writeUInt16LE(meta.name.length, 28);
  entry.writeUInt32LE(offset, 42);
  return { local: [header, meta.name], central: [entry, meta.name], size: end - offset };
}

function encodeEntry(file: ZipFile, offset: number) {
  const compressed = deflateRawSync(file.data);
  const stored = compressed.length >= file.data.length;
  const body = stored ? file.data : compressed;
  const encoded = encodeHeaders(
    {
      name: Buffer.from(file.name, "utf8"),
      method: stored ? 0 : 8,
      crc: crc32(file.data),
      compressedSize: body.length,
      size: file.data.length,
    },
    offset,
  );
  return { ...encoded, local: [...encoded.local, body] };
}

function encodeEnd(count: number, centralSize: number, offset: number) {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return end;
}

export function createZip(files: ZipFile[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const encoded = encodeEntry(file, offset);
    parts.push(...encoded.local);
    central.push(...encoded.central);
    offset += encoded.size;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  return Buffer.concat([...parts, ...central, encodeEnd(files.length, centralSize, offset)]);
}

async function fileCrc(path: string) {
  let crc = 0;
  let size = 0;
  for await (const chunk of Bun.file(path).stream()) {
    crc = crc32(chunk, crc);
    size += chunk.byteLength;
  }
  return { crc, size };
}

export function zipStream(files: ZipSource[], release?: () => void): ReadableStream<Uint8Array> {
  if (files.length > 0xffff) throw new ZipError("The backup has too many files for a zip archive.");
  const central: Uint8Array[] = [];
  let offset = 0;
  let index = 0;
  let body: { reader: ReadableStreamDefaultReader<Uint8Array>; left: number } | null = null;
  return new ReadableStream<Uint8Array>({
    async cancel() {
      try {
        await body?.reader.cancel();
      } finally {
        release?.();
      }
    },
    async pull(controller) {
      try {
        if (body) {
          const { done, value } = await body.reader.read();
          if (!done && value.byteLength <= body.left) {
            body.left -= value.byteLength;
            controller.enqueue(value);
            return;
          }
          if (!done || body.left !== 0)
            throw new ZipError("A file changed while the backup was made.");
          body = null;
        }
        const file = files[index++];
        if (file?.path) {
          const { crc, size } = await fileCrc(file.path);
          const encoded = encodeHeaders(
            { name: Buffer.from(file.name, "utf8"), method: 0, crc, compressedSize: size, size },
            offset,
          );
          offset += encoded.size;
          central.push(...encoded.central);
          body = { reader: Bun.file(file.path).stream().getReader(), left: size };
          controller.enqueue(Buffer.concat(encoded.local));
          return;
        }
        if (file) {
          const encoded = encodeEntry({ name: file.name, data: await file.read() }, offset);
          offset += encoded.size;
          central.push(...encoded.central);
          controller.enqueue(Buffer.concat(encoded.local));
          return;
        }
        const centralSize = central.reduce((sum, part) => sum + part.length, 0);
        controller.enqueue(
          Buffer.concat([...central, encodeEnd(files.length, centralSize, offset)]),
        );
        controller.close();
        release?.();
      } catch (error) {
        release?.();
        throw error;
      }
    },
  });
}

export function bufferSource(input: Uint8Array): ByteSource {
  const buf = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  return { size: buf.length, read: (offset, length) => buf.subarray(offset, offset + length) };
}

export function fileSource(fd: number): ByteSource {
  return {
    size: fstatSync(fd).size,
    read: (offset, length) => {
      const out = Buffer.alloc(length);
      let done = 0;
      while (done < length) {
        const n = readSync(fd, out, done, length - done, offset + done);
        if (n === 0) break;
        done += n;
      }
      return out.subarray(0, done);
    },
  };
}

export function listZip(source: ByteSource, maxBytes: number): ZipEntry[] {
  const tailStart = Math.max(0, source.size - 22 - 0xffff);
  const tail = source.read(tailStart, source.size - tailStart);
  let endAt = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === END) {
      endAt = i;
      break;
    }
  }
  if (endAt < 0) throw new ZipError("That file is not a valid zip archive.");
  const count = tail.readUInt16LE(endAt + 10);
  const centralSize = tail.readUInt32LE(endAt + 12);
  const centralAt = tail.readUInt32LE(endAt + 16);
  if (centralAt + centralSize > source.size) throw new ZipError("The zip archive is damaged.");
  const dir = source.read(centralAt, centralSize);
  const entries: ZipEntry[] = [];
  let at = 0;
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > dir.length || dir.readUInt32LE(at) !== CENTRAL) {
      throw new ZipError("The zip archive is damaged.");
    }
    const nameLength = dir.readUInt16LE(at + 28);
    const entry: ZipEntry = {
      method: dir.readUInt16LE(at + 10),
      crc: dir.readUInt32LE(at + 16),
      compressedSize: dir.readUInt32LE(at + 20),
      size: dir.readUInt32LE(at + 24),
      localOffset: dir.readUInt32LE(at + 42),
      name: dir.toString("utf8", at + 46, at + 46 + nameLength),
    };
    at += 46 + nameLength + dir.readUInt16LE(at + 30) + dir.readUInt16LE(at + 32);
    total += entry.size;
    if (total > maxBytes) throw new ZipError("The zip archive is too large to restore.");
    if (entry.name.endsWith("/")) continue;
    entries.push(entry);
  }
  return entries;
}

function dataStart(source: ByteSource, entry: ZipEntry) {
  const local = source.read(entry.localOffset, 30);
  if (local.length < 30 || local.readUInt32LE(0) !== LOCAL) {
    throw new ZipError("The zip archive is damaged.");
  }
  const start = entry.localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
  if (start + entry.compressedSize > source.size) throw new ZipError("The zip archive is damaged.");
  return start;
}

const CHUNK = 1024 * 1024;

export function saveZipEntry(source: ByteSource, entry: ZipEntry, path: string) {
  if (entry.method !== 0 && entry.method !== 8) {
    throw new ZipError("The zip archive uses an unsupported compression method.");
  }
  const start = dataStart(source, entry);
  const part = `${path}.part`;
  const out = openSync(part, "w");
  let crc = 0;
  let written = 0;
  const write = (data: Uint8Array) => {
    written += data.length;
    if (written > entry.size) throw new ZipError("The zip archive is damaged.");
    crc = crc32(data, crc);
    let done = 0;
    while (done < data.length) done += writeSync(out, data, done);
  };
  try {
    if (entry.method === 0) {
      for (let at = 0; at < entry.compressedSize; at += CHUNK) {
        write(source.read(start + at, Math.min(CHUNK, entry.compressedSize - at)));
      }
    } else {
      write(extractZipEntry(source, entry));
    }
    if (written !== entry.size || crc !== entry.crc) {
      throw new ZipError("The zip archive is damaged.");
    }
  } catch (error) {
    closeSync(out);
    rmSync(part, { force: true });
    throw error;
  }
  closeSync(out);
  renameSync(part, path);
}

export function extractZipEntry(source: ByteSource, entry: ZipEntry): Uint8Array {
  const start = dataStart(source, entry);
  const raw = source.read(start, entry.compressedSize);
  let data: Uint8Array;
  if (entry.method === 0) data = raw;
  else if (entry.method === 8) {
    try {
      data = inflateRawSync(raw, { maxOutputLength: Math.max(entry.size, 1) });
    } catch {
      throw new ZipError("The zip archive is damaged.");
    }
  } else throw new ZipError("The zip archive uses an unsupported compression method.");
  if (data.length !== entry.size || crc32(data) !== entry.crc) {
    throw new ZipError("The zip archive is damaged.");
  }
  return data;
}

export function readZip(input: Uint8Array, maxBytes: number): ZipFile[] {
  const source = bufferSource(input);
  return listZip(source, maxBytes).map((entry) => ({
    name: entry.name,
    data: extractZipEntry(source, entry),
  }));
}
