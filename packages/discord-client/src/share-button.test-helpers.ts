/**
 * Test-only helper. Do not import from production code.
 *
 * The action row `ShareButtonService.row()` is expected to build, spelled out
 * as the raw Discord JSON (action row 1, button 2, secondary style 2), so a
 * spec asserting on a reply that carries the share button compares against
 * the literal value Discord receives. These numbers are the real
 * discord-api-types values and the values `discordJsModuleMock()` uses.
 */
export const EXPECTED_SHARE_ROW = {
  type: 1,
  components: [
    {
      type: 2,
      style: 2,
      label: 'Share publicly 📣',
      custom_id: 'discord-client:share-publicly',
    },
  ],
};
