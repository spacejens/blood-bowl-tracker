import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { ComponentType } from 'discord.js';

export interface Component {
  type: ComponentType;
  content?: string;
  components?: Component[];
  custom_id?: string;
}

/** The text displays inside the message's container, in order. */
export function texts(body: RESTPostAPIChannelMessageJSONBody): string[] {
  const [container] = body.components as unknown as Component[];
  return (container.components ?? [])
    .filter((component) => component.type === ComponentType.TextDisplay)
    .map((component) => component.content ?? '');
}

/** The custom ids of every button or select menu below the container. */
export function linkIds(body: RESTPostAPIChannelMessageJSONBody): string[] {
  const [, ...rows] = body.components as unknown as Component[];
  return rows.flatMap((row) =>
    (row.components ?? []).map((component) => component.custom_id ?? ''),
  );
}
