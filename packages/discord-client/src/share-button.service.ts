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
  /** A fresh action row holding only the share button. */
  row(): APIActionRowComponent<APIButtonComponentWithCustomId> {
    return {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.Button,
          style: ButtonStyle.Secondary,
          label: SHARE_BUTTON_LABEL,
          custom_id: SHARE_BUTTON_CUSTOM_ID,
        },
      ],
    };
  }

  /** Whether `interaction` is a click on the share button itself. */
  isShareClick(interaction: RepliableInteraction): boolean {
    return (
      'customId' in interaction &&
      interaction.customId === SHARE_BUTTON_CUSTOM_ID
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
          'custom_id' in child && child.custom_id === SHARE_BUTTON_CUSTOM_ID,
      )
    );
  }
}
