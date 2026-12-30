import { Inject, Injectable } from '@nestjs/common';
import type {
  APIMessage,
  REST,
  RESTPostAPIChannelMessageJSONBody,
} from 'discord.js';
import {
  ChannelType,
  ComponentType,
  DiscordAPIError,
  RESTJSONErrorCodes,
  Routes,
} from 'discord.js';

import { DISCORD_BOT_TOKEN } from './discord-client.service';
import { DiscordRestFactoryService } from './discord-rest-factory.service';

/** How long a photo download may take before it is given up. */
const PHOTO_DOWNLOAD_TIMEOUT_MS = 15_000;

/** The file extensions of the image formats a bounty photo may have. */
const IMAGE_FILE_EXTENSION = /\.(png|jpe?g|gif|webp)$/iv;

/** Discord's limit on the length of a thread's name, and so a post's title. */
const MAX_POST_TITLE_LENGTH = 100;

/** What the service remembers about a channel once Discord has described it. */
export interface ChannelInfo {
  guildId: string | undefined;
  /**
   * Whether the channel is a forum or media channel, which holds posts
   * (threads) rather than messages.
   */
  holdsPosts: boolean;
}

/** The part of a gallery item's media this service reads. */
interface GalleryMedia {
  url: string;
  content_type?: string | null;
}

/**
 * An entry of a component's `items`: a media gallery's item carries media, a
 * collapsible's item nests further components.
 */
interface ComponentItem {
  media?: GalleryMedia;
  components?: readonly ComponentNode[];
}

/**
 * A message component as far as the photo search looks: containers, rows and
 * collapsible items nest further components, a media gallery lists items.
 */
interface ComponentNode {
  type: ComponentType;
  components?: readonly ComponentNode[];
  items?: readonly ComponentItem[];
}

/** Where a message's photo is downloaded from, and the name it is given. */
interface PhotoSource {
  url: string;
  name: string;
}

/**
 * An image uploaded with a message, or read back from one. A Components V2
 * message shows it by referring to `attachment://<name>`.
 */
export interface MessagePhoto {
  name: string;
  data: Buffer;
}

/** Where a message is that was posted earlier. */
export interface MessageLocation {
  channelId: string;
  messageId: string;
  /**
   * The id of the message's post, for a further message in a forum or media
   * post. Not needed for the post's first message, and ignored in any other
   * channel.
   */
  postId?: string;
}

/** What a message is posted with besides its body. */
export interface PostMessageOptions {
  /**
   * Uploaded as the message's only file, which the body can show as
   * `attachment://<photo.name>`.
   */
  photo?: MessagePhoto;
  /**
   * The post's title, needed in a forum or media channel and ignored in any
   * other; cut to Discord's 100-character limit.
   */
  title?: string;
  /**
   * An existing post to add the message to, rather than starting a new one.
   * Ignored where the channel holds no posts.
   */
  postId?: string;
}

/**
 * Posts a channel message the bot keeps track of, edits it, deletes it again,
 * reads its photo back, and looks up which guild a channel is in, over Discord's
 * REST API. One REST client per service instance, so every call shares its
 * rate-limit tracking; no gateway session is needed. The body is the raw
 * REST shape, which is what a Components V2 message is written in.
 *
 * The bot's messages may live in a text channel or in a forum or media
 * channel. In the latter, a message is by default the starter message of its
 * own post, whose thread has the message's id, so the id identifies both.
 * Further messages can be added to a post; one of those is identified by the
 * post's id and its own.
 *
 * Errors propagate to the caller, except that a message that no longer
 * exists (Discord's "Unknown Message"), or a post that no longer exists
 * (its thread is an "Unknown Channel"), counts as deleted, and as having no
 * photo.
 */
@Injectable()
export class ChannelMessageService {
  private readonly rest: REST;

  /** What Discord said about each channel, kept for the service's lifetime once known. */
  private readonly channels = new Map<string, ChannelInfo>();

  constructor(
    @Inject(DISCORD_BOT_TOKEN) token: string,
    restFactory: DiscordRestFactoryService,
  ) {
    this.rest = restFactory.create(token);
  }

  /**
   * Posts `body` to the channel and resolves to the posted message's id. In
   * a forum or media channel the body starts a new post titled
   * `options.title`, and the id is the post's (its thread's, which its
   * starter message shares). With `options.postId` naming an existing post,
   * the message is added to that post instead, and the id is the message's
   * own. With a photo, the message is uploaded with the photo as its only
   * file.
   */
  async postMessage(
    channelId: string,
    body: RESTPostAPIChannelMessageJSONBody,
    options: PostMessageOptions = {},
  ): Promise<string> {
    const { photo, title, postId } = options;
    const message =
      photo === undefined
        ? body
        : { ...body, attachments: [{ id: 0, filename: photo.name }] };
    const channel = await this.findChannel(channelId);
    const [route, payload]: [`/${string}`, object] = !channel.holdsPosts
      ? [Routes.channelMessages(channelId), message]
      : postId !== undefined
        ? [Routes.channelMessages(postId), message]
        : [
            Routes.threads(channelId),
            { name: this.postTitle(channelId, title), message },
          ];
    const files =
      photo === undefined
        ? {}
        : { files: [{ name: photo.name, data: photo.data }] };
    const created = (await this.rest.post(route, {
      body: payload,
      ...files,
    })) as { id: string };
    return created.id;
  }

  /** The title a post is started with, within Discord's limit. */
  private postTitle(channelId: string, title: string | undefined): string {
    if (title === undefined) {
      throw new Error(
        `Posting in forum or media channel ${channelId} needs a title`,
      );
    }
    // Cut by whole characters, so an emoji is never split in half.
    const characters = Array.from(title);
    return characters.length <= MAX_POST_TITLE_LENGTH
      ? title
      : `${characters.slice(0, MAX_POST_TITLE_LENGTH - 1).join('')}…`;
  }

  /**
   * The message's first image (content type `image/*`), downloaded: an
   * attachment, or an image in a Components V2 media gallery. Resolves
   * `undefined` when the message (or, in a forum or media channel, its post)
   * no longer exists or has no image. Any other Discord error, and a download
   * that fails or does not answer OK, rejects.
   */
  async readPhoto(
    channelId: string,
    messageId: string,
  ): Promise<MessagePhoto | undefined> {
    const channel = await this.findChannel(channelId);
    // A post's starter message lives in the post's own thread, under the
    // post's id.
    const location = channel.holdsPosts ? messageId : channelId;
    let message: APIMessage;
    try {
      message = (await this.rest.get(
        Routes.channelMessage(location, messageId),
      )) as APIMessage;
    } catch (error) {
      if (this.isGone(error, channel)) {
        return undefined;
      }
      throw error;
    }
    const image = this.findPhotoSource(message);
    if (image === undefined) {
      return undefined;
    }
    const response = await fetch(image.url, {
      signal: AbortSignal.timeout(PHOTO_DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(
        `Downloading photo ${image.name} of message ${messageId} in channel ${channelId} failed with status ${response.status}`,
      );
    }
    return {
      name: image.name,
      data: Buffer.from(await response.arrayBuffer()),
    };
  }

  /**
   * Where a message's first image can be downloaded: an image attachment, or,
   * on a Components V2 message, whose uploaded files Discord does not list as
   * attachments, the first image in a media gallery.
   */
  private findPhotoSource(message: APIMessage): PhotoSource | undefined {
    const attachment = message.attachments.find(
      (candidate) => candidate.content_type?.startsWith('image/') === true,
    );
    if (attachment !== undefined) {
      return { url: attachment.url, name: attachment.filename };
    }
    return this.findGalleryPhoto(message.components ?? []);
  }

  private findGalleryPhoto(
    components: readonly ComponentNode[],
  ): PhotoSource | undefined {
    for (const component of components) {
      if (component.type === ComponentType.MediaGallery) {
        const media = (component.items ?? []).find((item) =>
          this.isGalleryImage(item.media),
        )?.media;
        if (media !== undefined) {
          return { url: media.url, name: this.photoName(media) };
        }
      }
      const nested = this.findGalleryPhoto([
        ...(component.components ?? []),
        ...(component.items ?? []).flatMap((item) => item.components ?? []),
      ]);
      if (nested !== undefined) {
        return nested;
      }
    }
    return undefined;
  }

  /**
   * Whether gallery media is an image: by its content type when Discord gives
   * one, and otherwise, because Discord documents the field as optional, by
   * the image file extension its URL ends in.
   */
  private isGalleryImage(
    media: GalleryMedia | undefined,
  ): media is GalleryMedia {
    if (media === undefined) {
      return false;
    }
    if (media.content_type !== undefined && media.content_type !== null) {
      return media.content_type.startsWith('image/');
    }
    return IMAGE_FILE_EXTENSION.test(new URL(media.url).pathname);
  }

  /**
   * The file name a gallery photo was uploaded under, which is the last
   * segment of its URL, or `photo.<subtype>` from its content type when the
   * URL has none.
   */
  private photoName(media: GalleryMedia): string {
    const fileName = new URL(media.url).pathname
      .split('/')
      .filter((segment) => segment !== '')
      .pop();
    if (fileName?.includes('.') === true) {
      return decodeURIComponent(fileName);
    }
    return `photo.${media.content_type?.split('/')[1] ?? 'png'}`;
  }

  /**
   * The id of the guild the channel belongs to, `undefined` for a channel
   * outside any guild. Asked of Discord once per channel; a successful
   * answer is remembered, a failure propagates and is not, so the next call
   * asks again.
   */
  async findGuildId(channelId: string): Promise<string | undefined> {
    return (await this.findChannel(channelId)).guildId;
  }

  /**
   * The channel's guild and whether it holds posts, asked of Discord the
   * first time any call needs it and remembered once answered, which
   * `findGuildId` and every post, delete and read share. A failure
   * propagates and is not remembered.
   */
  async findChannel(channelId: string): Promise<ChannelInfo> {
    const known = this.channels.get(channelId);
    if (known !== undefined) {
      return known;
    }
    const channel = (await this.rest.get(Routes.channel(channelId))) as {
      guild_id?: string;
      type?: ChannelType;
    };
    const info: ChannelInfo = {
      guildId: channel.guild_id,
      holdsPosts:
        channel.type === ChannelType.GuildForum ||
        channel.type === ChannelType.GuildMedia,
    };
    this.channels.set(channelId, info);
    return info;
  }

  /**
   * Replaces a message's body. False when the message, or the post it is in,
   * no longer exists. An archived post is opened again first.
   */
  async editMessage(
    { channelId, messageId, postId }: MessageLocation,
    body: RESTPostAPIChannelMessageJSONBody,
  ): Promise<boolean> {
    const channel = await this.findChannel(channelId);
    const location = channel.holdsPosts ? (postId ?? messageId) : channelId;
    try {
      await this.inOpenThread(location, () =>
        this.rest.patch(Routes.channelMessage(location, messageId), { body }),
      );
      return true;
    } catch (error) {
      if (this.isGone(error, channel)) {
        return false;
      }
      throw error;
    }
  }

  /**
   * Deletes the message, or in a forum or media channel the post (thread)
   * it starts. With `postId` naming another message, only the one message
   * inside that post is deleted. One that no longer exists counts as deleted.
   */
  async deleteMessage(
    channelId: string,
    messageId: string,
    postId?: string,
  ): Promise<void> {
    const channel = await this.findChannel(channelId);
    try {
      if (!channel.holdsPosts) {
        await this.rest.delete(Routes.channelMessage(channelId, messageId));
      } else if (postId === undefined || postId === messageId) {
        await this.rest.delete(Routes.channel(messageId));
      } else {
        await this.inOpenThread(postId, () =>
          this.rest.delete(Routes.channelMessage(postId, messageId)),
        );
      }
    } catch (error) {
      if (this.isGone(error, channel)) {
        return;
      }
      throw error;
    }
  }

  /** Runs `act`, opening the thread and trying once more if it is archived. */
  private async inOpenThread(
    threadId: string,
    act: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await act();
    } catch (error) {
      if (
        !(error instanceof DiscordAPIError) ||
        error.code !== RESTJSONErrorCodes.InvalidActionOnArchivedThread
      ) {
        throw error;
      }
      await this.rest.patch(Routes.channel(threadId), {
        body: { archived: false },
      });
      await act();
    }
  }

  /**
   * Whether a Discord error means the message no longer exists: "Unknown
   * Message", or, in a channel of posts, "Unknown Channel" for the post's
   * thread.
   */
  private isGone(error: unknown, channel: ChannelInfo): boolean {
    if (!(error instanceof DiscordAPIError)) {
      return false;
    }
    return (
      error.code === RESTJSONErrorCodes.UnknownMessage ||
      (channel.holdsPosts && error.code === RESTJSONErrorCodes.UnknownChannel)
    );
  }
}
