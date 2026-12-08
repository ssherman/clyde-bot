import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FetchFn } from '../../core/http.js';
import type { NewAttachment, Quote } from './store.js';

export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const FETCH_TIMEOUT_MS = 15_000;
const MAX_FILENAME_LENGTH = 255;

export interface SourceFile {
  url: string;
  filename: string;
  contentType: string | null;
  size: number;
}

const EXT_BY_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};
const EXT_BY_SUFFIX: Record<string, string> = {
  '.png': 'png',
  '.jpg': 'jpg',
  '.jpeg': 'jpg',
  '.gif': 'gif',
  '.webp': 'webp',
};

function baseType(contentType: string): string {
  return (contentType.split(';')[0] ?? '').trim().toLowerCase();
}

function extFromName(filename: string): string | null {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return null;
  return EXT_BY_SUFFIX[filename.slice(dot).toLowerCase()] ?? null;
}

/** Whitelisted extension for an image, or null when it is not a supported image. */
function imageExtension(file: SourceFile): string | null {
  if (file.contentType !== null) return EXT_BY_TYPE[baseType(file.contentType)] ?? null;
  return extFromName(file.filename);
}

export function isImage(file: SourceFile): boolean {
  return imageExtension(file) !== null;
}

export function attachmentDir(guildId: string, messageId: string): string {
  return `attachments/${guildId}/${messageId}`;
}

/** Reads the body while counting bytes; returns null on any failure or overrun. */
async function download(fetchFn: FetchFn, url: string): Promise<Buffer | null> {
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const reader: ReadableStreamDefaultReader<Uint8Array> = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  } catch {
    return null;
  }
}

export async function storeAttachments(
  deps: { fetch: FetchFn; dataDir: string },
  files: SourceFile[],
  relDir: string,
): Promise<{ attachments: NewAttachment[]; failedImages: number }> {
  const attachments: NewAttachment[] = [];
  let failedImages = 0;
  let stored = 0;

  for (const [position, file] of files.entries()) {
    const base = {
      filename: file.filename.slice(0, MAX_FILENAME_LENGTH),
      contentType: file.contentType,
      size: file.size,
    };
    const ext = imageExtension(file);
    if (ext === null) {
      attachments.push({ ...base, kind: 'file', storedPath: null });
      continue;
    }
    const notStored: NewAttachment = { ...base, kind: 'image', storedPath: null };
    if (stored >= MAX_IMAGES) {
      attachments.push(notStored);
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      failedImages++;
      attachments.push(notStored);
      continue;
    }
    const data = await download(deps.fetch, file.url);
    const storedPath = `${relDir}/${position}.${ext}`;
    if (data !== null) {
      try {
        await mkdir(join(deps.dataDir, relDir), { recursive: true });
        await writeFile(join(deps.dataDir, storedPath), data);
      } catch {
        await rm(join(deps.dataDir, storedPath), { force: true }).catch(() => undefined);
        failedImages++;
        attachments.push(notStored);
        continue;
      }
      stored++;
      attachments.push({ ...base, size: data.byteLength, kind: 'image', storedPath });
    } else {
      failedImages++;
      attachments.push(notStored);
    }
  }
  return { attachments, failedImages };
}

export async function deleteStoredAttachments(
  dataDir: string,
  quote: Pick<Quote, 'guildId' | 'messageId'>,
): Promise<void> {
  const isSnowflake = (id: string) => /^[0-9]+$/.test(id);
  if (!isSnowflake(quote.guildId) || !isSnowflake(quote.messageId)) return;
  await rm(join(dataDir, attachmentDir(quote.guildId, quote.messageId)), {
    recursive: true,
    force: true,
  });
}
