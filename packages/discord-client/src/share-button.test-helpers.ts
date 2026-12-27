import type { APIActionRowComponent, APIButtonComponent } from 'discord.js';
import { ButtonStyle, ComponentType } from 'discord.js';

/**
 * Test-only helper. Do not import from production code.
 *
 * The action row `ShareButtonService.row()` is expected to build, spelled out
 * as the Discord JSON, so a spec asserting on a reply that carries the share
 * button compares against the literal shape Discord receives. In a spec that
 * mocks `discord.js`, the enum members resolve to the values of
 * `discordJsModuleMock()`, which match the real discord-api-types values.
 */
export const EXPECTED_SHARE_ROW = {
  type: ComponentType.ActionRow,
  components: [
    {
      type: ComponentType.Button,
      style: ButtonStyle.Secondary,
      label: 'Share publicly 📣',
      custom_id: 'discord-client:share-publicly',
    },
  ],
} as const satisfies APIActionRowComponent<APIButtonComponent>;
