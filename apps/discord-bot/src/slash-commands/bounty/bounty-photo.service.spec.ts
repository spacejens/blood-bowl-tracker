import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Attachment } from 'discord.js';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MAX_BOUNTY_PHOTO_BYTES } from './bounty-limits';
import { BountyPhotoService } from './bounty-photo.service';

function attachment(fields: Partial<Attachment>): Attachment {
  return mock<Attachment>({
    name: 'Grim on the pitch.PNG',
    contentType: 'image/png',
    size: 1000,
    url: 'https://cdn/grim.png',
    ...fields,
  });
}

describe('BountyPhotoService', () => {
  let service: BountyPhotoService;
  let fetchMock: Mock;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    errorLog = mock<ErrorLogService>();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountyPhotoService,
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(BountyPhotoService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('downloads an image and names it after the wanted post', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1, 2]), { status: 200 }),
    );

    await expect(service.download(attachment({}))).resolves.toEqual({
      photo: { name: 'wanted.png', data: Buffer.from([1, 2]) },
    });
    expect(fetchMock).toHaveBeenCalledWith('https://cdn/grim.png', {
      signal: expect.any(AbortSignal) as AbortSignal,
    });
  });

  it('reports a download whose body fails after the headers arrive', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: () => Promise.reject(new TypeError('terminated')),
    });

    await expect(service.download(attachment({}))).resolves.toEqual({
      error: 'photoDownloadFailed',
    });
  });

  it('aborts the download at the 15 second deadline', async () => {
    vi.useFakeTimers();
    // Node's own AbortSignal.timeout ignores fake timers, so it is stood in
    // for by one scheduled on them.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort();
      }, ms);
      return controller.signal;
    });
    try {
      fetchMock.mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => {
              reject(
                new DOMException('The operation timed out', 'TimeoutError'),
              );
            });
          }),
      );

      const result = service.download(attachment({}));
      await vi.advanceTimersByTimeAsync(0);
      const init = fetchMock.mock.calls[0]?.[1] as { signal: AbortSignal };

      await vi.advanceTimersByTimeAsync(14_999);
      expect(init.signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(init.signal.aborted).toBe(true);
      await expect(result).resolves.toEqual({ error: 'photoDownloadFailed' });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['image/png', 'wanted.png'],
    ['image/jpeg', 'wanted.jpg'],
    ['image/gif', 'wanted.gif'],
    ['image/webp', 'wanted.webp'],
    ['IMAGE/JPEG', 'wanted.jpg'],
    ['image/png; charset=binary', 'wanted.png'],
  ])('accepts %s and names it %s', async (contentType, name) => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1]), { status: 200 }),
    );

    const result = await service.download(attachment({ contentType }));

    expect(result).toEqual({ photo: { name, data: Buffer.from([1]) } });
  });

  it('takes the extension from the content type, not the file name', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1]), { status: 200 }),
    );

    const result = await service.download(
      attachment({ name: 'grim.final', contentType: 'image/png' }),
    );

    expect(result).toEqual({
      photo: { name: 'wanted.png', data: Buffer.from([1]) },
    });
  });

  it.each([
    ['a non-image', { contentType: 'application/pdf' }],
    ['an attachment of unknown type', { contentType: null }],
    ['an SVG image', { contentType: 'image/svg+xml' }],
    ['a HEIC image', { contentType: 'image/heic' }],
  ])('refuses %s without downloading it', async (_, fields) => {
    await expect(service.download(attachment(fields))).resolves.toEqual({
      error: 'photoNotImage',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts a photo of exactly the size cap', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1]), { status: 200 }),
    );

    const result = await service.download(
      attachment({ size: MAX_BOUNTY_PHOTO_BYTES }),
    );

    expect(result).toHaveProperty('photo');
  });

  it('refuses a photo over the size cap without downloading it', async () => {
    await expect(
      service.download(attachment({ size: MAX_BOUNTY_PHOTO_BYTES + 1 })),
    ).resolves.toEqual({ error: 'photoNotImage' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a download that does not answer OK', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));

    await expect(service.download(attachment({}))).resolves.toEqual({
      error: 'photoDownloadFailed',
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      'Downloading bounty photo Grim on the pitch.PNG failed: status 404',
    );
  });

  it('reports a download that fails', async () => {
    const failure = new TypeError('fetch failed');
    fetchMock.mockRejectedValue(failure);

    await expect(service.download(attachment({}))).resolves.toEqual({
      error: 'photoDownloadFailed',
    });
    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.any(Logger),
      'Downloading bounty photo Grim on the pitch.PNG failed',
      failure,
    );
  });

  it('reports a download that fails with something that is not an error', async () => {
    fetchMock.mockRejectedValue('boom');

    await expect(service.download(attachment({}))).resolves.toEqual({
      error: 'photoDownloadFailed',
    });
    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.any(Logger),
      'Downloading bounty photo Grim on the pitch.PNG failed',
      'boom',
    );
  });
});
