import type { MessagePhoto } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { Attachment } from 'discord.js';

import { MAX_BOUNTY_PHOTO_BYTES } from './bounty-limits';
import type { BountyErrorKind } from './bounty-reply.service';

/** The image types Discord renders inline, with the extension each gets. */
const PHOTO_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

/** How long a photo download may take before it is given up. */
const DOWNLOAD_TIMEOUT_MS = 15_000;

/**
 * Checks and downloads the photo an admin attaches to `/addbounty` or
 * `/editbounty`, before anything is stored, so an unusable photo leaves
 * nothing changed. A photo must be a PNG, JPEG, GIF or WebP image (the
 * types Discord renders inline) of at most `MAX_BOUNTY_PHOTO_BYTES`. It is
 * renamed `wanted.<ext>`, with the extension taken from the content type
 * and never from the uploaded file's name, so the announcement can refer to
 * it as `attachment://wanted.<ext>` and Discord recognises it as an image.
 * A failed download is logged and reported, never thrown.
 */
@Injectable()
export class BountyPhotoService {
  private readonly logger = new Logger(BountyPhotoService.name);

  constructor(private readonly errorLog: ErrorLogService) {}

  async download(
    attachment: Attachment,
  ): Promise<{ photo: MessagePhoto } | { error: BountyErrorKind }> {
    const extension = this.extension(attachment.contentType);
    if (extension === undefined || attachment.size > MAX_BOUNTY_PHOTO_BYTES) {
      return { error: 'photoNotImage' };
    }
    try {
      const response = await fetch(attachment.url, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!response.ok) {
        this.logger.warn(
          `Downloading bounty photo ${attachment.name} failed: status ${response.status}`,
        );
        return { error: 'photoDownloadFailed' };
      }
      return {
        photo: {
          name: `wanted.${extension}`,
          data: Buffer.from(await response.arrayBuffer()),
        },
      };
    } catch (error) {
      this.errorLog.logWarn(
        this.logger,
        `Downloading bounty photo ${attachment.name} failed`,
        error,
      );
      return { error: 'photoDownloadFailed' };
    }
  }

  private extension(contentType: string | null): string | undefined {
    const mediaType = contentType?.split(';')[0]?.trim().toLowerCase();
    return mediaType === undefined ? undefined : PHOTO_EXTENSIONS[mediaType];
  }
}
