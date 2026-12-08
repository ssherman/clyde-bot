import { mkdtemp, readdir, readFile, rm, mkdir, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_IMAGE_BYTES,
  attachmentDir,
  deleteStoredAttachments,
  isImage,
  storeAttachments,
  type SourceFile,
} from './attachments.js';

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'clyde-att-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
});

function f(over: Partial<SourceFile> = {}): SourceFile {
  return {
    url: 'https://cdn.test/a.png',
    filename: 'a.png',
    contentType: 'image/png',
    size: 3,
    ...over,
  };
}

type Responder = () => Response | Promise<Response>;
function fakeFetch(routes: Record<string, Responder>) {
  return vi.fn(async (input: string | URL) => {
    const r = routes[String(input)];
    if (!r) throw new Error(`unexpected fetch ${String(input)}`);
    return r();
  });
}
const bytes =
  (...n: number[]) =>
  () =>
    new Response(new Uint8Array(n));
/** Silences and records console.error for a test that hits a failure path. */
const spyErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const logged = (spy: ReturnType<typeof spyErrors>) => spy.mock.calls.map((c) => c.join(' '));
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

describe('isImage', () => {
  it('classifies images', () => {
    expect(isImage(f({ contentType: 'image/png' }))).toBe(true);
    expect(isImage(f({ contentType: 'IMAGE/JPEG; charset=binary' }))).toBe(true);
    expect(isImage(f({ contentType: null, filename: 'a.WEBP' }))).toBe(true);
    expect(isImage(f({ contentType: 'image/svg+xml', filename: 'a.svg' }))).toBe(false);
    expect(isImage(f({ contentType: 'video/mp4', filename: 'a.mp4' }))).toBe(false);
    expect(isImage(f({ contentType: null, filename: 'notes' }))).toBe(false);
  });
});

describe('attachmentDir', () => {
  it('builds the relative directory', () => {
    expect(attachmentDir('g', 'm')).toBe('attachments/g/m');
  });
});

describe('storeAttachments', () => {
  it('stores an image and records a non-image without fetching it', async () => {
    const fetchMock = fakeFetch({ 'https://cdn.test/a.png': bytes(1, 2, 3, 4) });
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [
        f(),
        f({ url: 'https://cdn.test/v.mp4', filename: 'v.mp4', contentType: 'video/mp4', size: 9 }),
      ],
      'attachments/g/m',
    );
    expect(r.failedImages).toBe(0);
    expect(r.attachments).toEqual([
      {
        kind: 'image',
        filename: 'a.png',
        contentType: 'image/png',
        size: 4,
        storedPath: 'attachments/g/m/0.png',
      },
      { kind: 'file', filename: 'v.mp4', contentType: 'video/mp4', size: 9, storedPath: null },
    ]);
    expect([...(await readFile(join(dataDir, 'attachments/g/m/0.png')))]).toEqual([1, 2, 3, 4]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).not.toContain('https://cdn.test/v.mp4');
  });

  it('uses the file name extension when there is no content type', async () => {
    const fetchMock = fakeFetch({ 'https://cdn.test/a.png': bytes(1) });
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [f({ contentType: null, filename: 'Pic.JPEG' })],
      'attachments/g/m',
    );
    expect(r.attachments[0]?.storedPath).toBe('attachments/g/m/0.jpg');
  });

  it('passes a timeout signal to fetch', async () => {
    const fetchMock = fakeFetch({ 'https://cdn.test/a.png': bytes(1) });
    await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [f()],
      'attachments/g/m',
    );
    const init = fetchMock.mock.calls[0] as unknown as [unknown, { signal?: AbortSignal }];
    expect(init[1].signal).toBeInstanceOf(AbortSignal);
  });

  it('stores at most 4 images and records the 5th as not stored without counting a failure', async () => {
    const routes: Record<string, Responder> = {};
    const files: SourceFile[] = [];
    for (let i = 0; i < 5; i++) {
      const url = `https://cdn.test/${i}.png`;
      routes[url] = bytes(i);
      files.push(f({ url, filename: `${i}.png` }));
    }
    const fetchMock = fakeFetch(routes);
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      files,
      'attachments/g/m',
    );
    expect(r.failedImages).toBe(0);
    expect(r.attachments.map((a) => a.storedPath)).toEqual([
      'attachments/g/m/0.png',
      'attachments/g/m/1.png',
      'attachments/g/m/2.png',
      'attachments/g/m/3.png',
      null,
    ]);
    expect(r.attachments[4]?.kind).toBe('image');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('skips an image whose declared size is over the limit, without fetching', async () => {
    const errors = spyErrors();
    const fetchMock = fakeFetch({});
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [f({ size: MAX_IMAGE_BYTES + 1 })],
      'attachments/g/m',
    );
    expect(r).toEqual({
      attachments: [expect.objectContaining({ kind: 'image', storedPath: null })],
      failedImages: 1,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged(errors)).toEqual([
      expect.stringMatching(/position 0 .*declared size 10485761 bytes is over the limit/),
    ]);
  });

  it('rejects a body larger than the limit even when the declared size is 0, and leaves no file behind', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        // Keep sending until the reader cancels; the cap is 10 MB + 1 byte.
        sent += chunk.length;
        if (sent > MAX_IMAGE_BYTES + 2 * chunk.length) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const errors = spyErrors();
    const fetchMock = fakeFetch({ 'https://cdn.test/a.png': () => new Response(body) });
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [f({ size: 0 })],
      'attachments/g/m',
    );
    expect(r.failedImages).toBe(1);
    expect(r.attachments[0]).toEqual(expect.objectContaining({ kind: 'image', storedPath: null }));
    const left = (await exists(join(dataDir, 'attachments/g/m')))
      ? await readdir(join(dataDir, 'attachments/g/m'))
      : [];
    expect(left).toEqual([]);
    // It stopped reading shortly after the limit rather than draining the body.
    expect(sent).toBeLessThanOrEqual(MAX_IMAGE_BYTES + 3 * chunk.length);
    expect(logged(errors)).toEqual([expect.stringMatching(/position 0 .*over the limit/)]);
  });

  it('accepts a body of exactly the limit', async () => {
    const fetchMock = fakeFetch({
      'https://cdn.test/a.png': () => new Response(new Uint8Array(MAX_IMAGE_BYTES)),
    });
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [f({ size: MAX_IMAGE_BYTES })],
      'attachments/g/m',
    );
    expect(r.failedImages).toBe(0);
    expect(r.attachments[0]?.size).toBe(MAX_IMAGE_BYTES);
  });

  it('counts a 404 and a rejected fetch as failed images and still returns the others', async () => {
    spyErrors();
    const fetchMock = fakeFetch({
      'https://cdn.test/404.png': () => new Response('no', { status: 404 }),
      'https://cdn.test/boom.png': () => Promise.reject(new Error('network down')),
      'https://cdn.test/ok.png': bytes(7),
    });
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [
        f({ url: 'https://cdn.test/404.png' }),
        f({ url: 'https://cdn.test/boom.png' }),
        f({ url: 'https://cdn.test/ok.png' }),
      ],
      'attachments/g/m',
    );
    expect(r.failedImages).toBe(2);
    expect(r.attachments.map((a) => a.storedPath)).toEqual([null, null, 'attachments/g/m/2.png']);
    expect(r.attachments.every((a) => a.kind === 'image')).toBe(true);
  });

  it('a failed image does not use up one of the 4 slots', async () => {
    spyErrors();
    const routes: Record<string, Responder> = {
      'https://cdn.test/0.png': () => new Response('x', { status: 500 }),
    };
    const files: SourceFile[] = [f({ url: 'https://cdn.test/0.png' })];
    for (let i = 1; i < 5; i++) {
      const url = `https://cdn.test/${i}.png`;
      routes[url] = bytes(i);
      files.push(f({ url }));
    }
    const r = await storeAttachments(
      { fetch: fakeFetch(routes) as unknown as typeof fetch, dataDir },
      files,
      'attachments/g/m',
    );
    expect(r.failedImages).toBe(1);
    expect(r.attachments.filter((a) => a.storedPath !== null)).toHaveLength(4);
  });

  it('logs each failure with its position and reason, but never the signed query string', async () => {
    const errors = spyErrors();
    const fetchMock = fakeFetch({
      'https://cdn.test/att/404.png?ex=1&hm=SECRET': () => new Response('no', { status: 404 }),
      'https://cdn.test/att/boom.png?ex=1&hm=SECRET': () =>
        Promise.reject(new Error('network down')),
      'https://cdn.test/att/ok.png?ex=1&hm=SECRET': bytes(7),
    });
    await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [
        f({ url: 'https://cdn.test/att/404.png?ex=1&hm=SECRET' }),
        f({ url: 'https://cdn.test/att/ok.png?ex=1&hm=SECRET' }),
        f({ url: 'https://cdn.test/att/boom.png?ex=1&hm=SECRET' }),
      ],
      'attachments/g/m',
    );
    const lines = logged(errors);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/position 0 .*cdn\.test\/att\/404\.png.*HTTP 404/);
    expect(lines[1]).toMatch(/position 2 .*cdn\.test\/att\/boom\.png.*network down/);
    for (const line of lines) {
      expect(line).not.toContain('SECRET');
      expect(line).not.toContain('?');
    }
  });

  it('counts and logs an image that cannot be written to disk', async () => {
    const errors = spyErrors();
    await writeFile(join(dataDir, 'attachments'), 'not a folder');
    const fetchMock = fakeFetch({ 'https://cdn.test/a.png': bytes(1) });
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [f()],
      'attachments/g/m',
    );
    expect(r.failedImages).toBe(1);
    expect(r.attachments[0]).toEqual(expect.objectContaining({ kind: 'image', storedPath: null }));
    expect(logged(errors)).toEqual([
      expect.stringMatching(/position 0 .*cdn\.test\/a\.png.*E[A-Z]+/),
    ]);
  });

  it('logs nothing when every image is stored', async () => {
    const errors = spyErrors();
    await storeAttachments(
      {
        fetch: fakeFetch({ 'https://cdn.test/a.png': bytes(1) }) as unknown as typeof fetch,
        dataDir,
      },
      [f()],
      'attachments/g/m',
    );
    expect(errors).not.toHaveBeenCalled();
  });

  it('never uses the uploaded name on disk', async () => {
    const fetchMock = fakeFetch({
      'https://cdn.test/a.png': bytes(1),
      'https://cdn.test/b.jpg': bytes(2),
    });
    const r = await storeAttachments(
      { fetch: fetchMock as unknown as typeof fetch, dataDir },
      [
        f({ filename: '../../../etc/evil.png', contentType: 'image/png' }),
        f({
          url: 'https://cdn.test/b.jpg',
          filename: 'x'.repeat(300) + '.jpg',
          contentType: 'image/jpeg',
        }),
      ],
      'attachments/g/m',
    );
    expect(r.attachments.map((a) => a.storedPath)).toEqual([
      'attachments/g/m/0.png',
      'attachments/g/m/1.jpg',
    ]);
    expect(r.attachments[0]?.filename).toBe('../../../etc/evil.png');
    expect(r.attachments[1]?.filename.length).toBe(255);
    expect((await readdir(join(dataDir, 'attachments/g/m'))).sort()).toEqual(['0.png', '1.jpg']);
  });
});

describe('deleteStoredAttachments', () => {
  it('removes the directory and tolerates a missing one', async () => {
    const dir = join(dataDir, 'attachments/123/456');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '0.png'), 'x');
    await mkdir(join(dataDir, 'attachments/123/789'), { recursive: true });
    await deleteStoredAttachments(dataDir, { guildId: '123', messageId: '456' });
    expect(await exists(dir)).toBe(false);
    expect(await exists(join(dataDir, 'attachments/123/789'))).toBe(true);
    await expect(
      deleteStoredAttachments(dataDir, { guildId: '123', messageId: '456' }),
    ).resolves.toBeUndefined();
  });

  it('does nothing when an id is not all digits', async () => {
    await mkdir(join(dataDir, 'attachments/123/456'), { recursive: true });
    await writeFile(join(dataDir, 'keep.txt'), 'x');
    for (const q of [
      { guildId: '..', messageId: '..' },
      { guildId: '123', messageId: '..' },
      { guildId: '', messageId: '456' },
      { guildId: '123/..', messageId: '456' },
      { guildId: '123', messageId: '4 5' },
    ]) {
      await deleteStoredAttachments(dataDir, q);
    }
    expect(await exists(join(dataDir, 'attachments/123/456'))).toBe(true);
    expect(await exists(join(dataDir, 'keep.txt'))).toBe(true);
  });
});
