import { Injectable } from '@nestjs/common';
import type {
  APIActionRowComponent,
  APIButtonComponentWithCustomId,
  APIMessageTopLevelComponent,
  RepliableInteraction,
} from 'discord.js';
import { ButtonStyle, ComponentType } from 'discord.js';

/**
 * The share button's customId, reserved by this package: the dispatcher
 * registers its own handler on it before any host application handler.
 */
export const SHARE_BUTTON_CUSTOM_ID = 'discord-client:share-publicly';

/** The emoji follows the text so the button stands out from the others. */
const SHARE_BUTTON_LABEL = 'Share publicly 📣';

/**
 * The "Share publicly" button appended to private interaction replies: how it
 * looks, how a click on it is recognised, and how it is taken back out of a
 * message's components. The button always sits alone in its own action row,
 * so removing it means removing that row. Pure and dependency-free.
 */
@Injectable()
export class ShareButtonService {
  /**
   * A fresh action row holding only the share button. A `promptKey` makes it
   * the button of a share prompt (see `ShareReplyService.offerPrompt`), which
   * shares the reply that key stands for instead of the message it is on.
   */
  row(
    promptKey?: string,
  ): APIActionRowComponent<APIButtonComponentWithCustomId> {
    return {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Secondary,
          label: SHARE_BUTTON_LABEL,
          custom_id:
            promptKey === undefined
              ? SHARE_BUTTON_CUSTOM_ID
              : `${SHARE_BUTTON_CUSTOM_ID}:${promptKey}`,
        },
      ],
    };
  }

  /**
   * Whether `interaction` is a click on a share button: the one on a reply
   * or the one of a share prompt.
   */
  isShareClick(interaction: RepliableInteraction): boolean {
    return (
      'customId' in interaction && this.isShareCustomId(interaction.customId)
    );
  }

  /**
   * The key of the share prompt a share button's `customId` belongs to;
   * `undefined` for the button on a reply itself and for any other button.
   */
  promptKey(customId: string): string | undefined {
    const prefix = `${SHARE_BUTTON_CUSTOM_ID}:`;
    return customId.startsWith(prefix)
      ? customId.slice(prefix.length)
      : undefined;
  }

  private isShareCustomId(customId: string): boolean {
    return (
      customId === SHARE_BUTTON_CUSTOM_ID ||
      this.promptKey(customId) !== undefined
    );
  }

  /** `components` without the share button's row, other rows in order. */
  withoutShareRow(
    components: readonly APIMessageTopLevelComponent[],
  ): APIMessageTopLevelComponent[] {
    return components.filter((component) => !this.isShareRow(component));
  }

  private isShareRow(component: APIMessageTopLevelComponent): boolean {
    return (
      component.type === ComponentType.ActionRow &&
      component.components.some(
        (child) =>
          'custom_id' in child && this.isShareCustomId(child.custom_id),
      )
    );
  }
}
