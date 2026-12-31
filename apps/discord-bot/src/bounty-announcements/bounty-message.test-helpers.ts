import { defined } from '@blood-bowl-tracker/test-support';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { ComponentType } from 'discord.js';

export interface Component {
  type: ComponentType;
  content?: string;
  components?: Component[];
  items?: { media: { url: string } }[];
}

/** The text displays inside the message's container, in order. */
export function texts(body: RESTPostAPIChannelMessageJSONBody): string[] {
  const [container] = body.components as unknown as Component[];
  return (defined(container).components ?? [])
    .filter((component) => component.type === ComponentType.TextDisplay)
    .map((component) => component.content ?? '');
}

/** The types of the components inside the message's container, in order. */
export function containerTypes(
  body: RESTPostAPIChannelMessageJSONBody,
): ComponentType[] {
  const [container] = body.components as unknown as Component[];
  return (defined(container).components ?? []).map(
    (component) => component.type,
  );
}

/** The urls of every media gallery item inside the message's container. */
export function mediaUrls(body: RESTPostAPIChannelMessageJSONBody): string[] {
  const [container] = body.components as unknown as Component[];
  return (defined(container).components ?? [])
    .filter((component) => component.type === ComponentType.MediaGallery)
    .flatMap((component) =>
      (component.items ?? []).map((item) => item.media.url),
    );
}
