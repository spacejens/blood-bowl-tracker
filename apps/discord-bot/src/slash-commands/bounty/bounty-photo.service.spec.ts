import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Attachment } from 'discord.js';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_BOUNTY_PHOTO_BYTES } from './bounty-limits';
import { BountyPhotoService } from './bounty-photo.service';

function attachment(fields: Partial<Attachment>): Attachment {
  return {
    name: 'Grim on the pitch.PNG',
    contentType: 'image/png',
    size: 1000,
    url: 'https://cdn/grim.png',
    ...fields,
  } as Attachment;
}

describe('BountyPhotoService', () => {
  let service: BountyPhotoService;
  let fetchMock: Mock;

  beforeEach(async () => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [BountyPhotoService],
    }).compile();
    service = moduleRef.get(BountyPhotoService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('downloads an image and names it after the wanted post, keeping its extension', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1, 2]), { status: 200 }),
    );

    await expect(service.download(attachment({}))).resolves.toEqual({
      photo: { name: 'wanted.png', data: Buffer.from([1, 2]) },
    });
    expect(fetchMock).toHaveBeenCalledWith('https://cdn/grim.png');
  });

  it('takes the extension from the content type when the name has none', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1]), { status: 200 }),
    );

    const result = await service.download(
      attachment({ name: 'grim', contentType: 'image/jpeg' }),
    );

    expect(result).toEqual({
      photo: { name: 'wanted.jpeg', data: Buffer.from([1]) },
    });
  });

  it('names the photo without an extension when neither gives one', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1]), { status: 200 }),
    );

    const result = await service.download(
      attachment({ name: 'grim', contentType: 'image/svg+xml' }),
    );

    expect(result).toEqual({
      photo: { name: 'wanted', data: Buffer.from([1]) },
    });
  });

  it.each([
    ['a non-image', { contentType: 'application/pdf' }],
    ['an attachment of unknown type', { contentType: null }],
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
      'Downloading bounty photo https://cdn/grim.png failed: status 404',
    );
  });

  it('reports a download that fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(service.download(attachment({}))).resolves.toEqual({
      error: 'photoDownloadFailed',
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      'Downloading bounty photo https://cdn/grim.png failed: fetch failed',
    );
  });

  it('reports a download that fails with something that is not an error', async () => {
    fetchMock.mockRejectedValue('boom');

    await expect(service.download(attachment({}))).resolves.toEqual({
      error: 'photoDownloadFailed',
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      'Downloading bounty photo https://cdn/grim.png failed: boom',
    );
  });
});
