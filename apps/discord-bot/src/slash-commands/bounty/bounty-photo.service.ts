import type { MessagePhoto } from '@blood-bowl-tracker/discord-client';
import { Injectable, Logger } from '@nestjs/common';
import type { Attachment } from 'discord.js';

import { MAX_BOUNTY_PHOTO_BYTES } from './bounty-limits';
import type { BountyErrorKind } from './bounty-reply.service';

/** A file extension a photo may keep: a dot and a few letters or digits. */
const EXTENSION = /\.[a-z0-9]{1,5}$/i;
const CONTENT_SUBTYPE = /^image\/([a-z0-9]{1,5})$/i;

/**
 * Checks and downloads the photo an admin attaches to `/addbounty` or
 * `/editbounty`, before anything is stored, so an unusable photo leaves
 * nothing changed. A photo must be an image (content type `image/*`) of at
 * most `MAX_BOUNTY_PHOTO_BYTES`. It is renamed `wanted.<ext>`, keeping the
 * uploaded file's extension (or one taken from the content type), so the
 * announcement can refer to it as `attachment://wanted.<ext>` whatever the
 * original name held. A failed download is logged and reported, never
 * thrown.
 */
@Injectable()
export class BountyPhotoService {
  private readonly logger = new Logger(BountyPhotoService.name);

  async download(
    attachment: Attachment,
  ): Promise<{ photo: MessagePhoto } | { error: BountyErrorKind }> {
    if (
      attachment.contentType?.startsWith('image/') !== true ||
      attachment.size > MAX_BOUNTY_PHOTO_BYTES
    ) {
      return { error: 'photoNotImage' };
    }
    try {
      const response = await fetch(attachment.url);
      if (!response.ok) {
        this.logger.warn(
          `Downloading bounty photo ${attachment.url} failed: status ${response.status}`,
        );
        return { error: 'photoDownloadFailed' };
      }
      return {
        photo: {
          name: this.fileName(attachment),
          data: Buffer.from(await response.arrayBuffer()),
        },
      };
    } catch (error) {
      this.logger.warn(
        `Downloading bounty photo ${attachment.url} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { error: 'photoDownloadFailed' };
    }
  }

  private fileName(attachment: Attachment): string {
    const extension =
      EXTENSION.exec(attachment.name)?.[0] ??
      this.subtypeExtension(attachment.contentType);
    return `wanted${extension.toLowerCase()}`;
  }

  private subtypeExtension(contentType: string | null): string {
    const subtype = CONTENT_SUBTYPE.exec(contentType ?? '')?.[1];
    return subtype === undefined ? '' : `.${subtype}`;
  }
}
