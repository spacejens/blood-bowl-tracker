import { defined } from '@blood-bowl-tracker/test-support';
import { ButtonStyle, ComponentType } from 'discord.js';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ButtonCustomIdPrefix } from './deepdive/button-custom-ids';
import type {
  EntityComponentEntry,
  EntityComponents,
} from './entity-components.service';
import type { EntityComponentsService } from './entity-components.service';

/**
 * An arbitrary emoji for the canned component rows a spec hands to
 * `buildEntityComponents.mockResolvedValue(...)`. It has no significance: such a
 * spec only checks that its canned rows come back unchanged.
 *
 * Test-only. Do not import from production code.
 */
export const STUB_BUTTON_EMOJI = { name: '❓' } as const;

/**
 * What `getEmojiForPrefix` returns from every mock in this file: a marker
 * naming the prefix it was asked about, not the real emoji. It deliberately
 * does NOT reproduce `ENTITY_EMOJI_BY_PREFIX` — that map is covered by
 * `entity-components.service.spec.ts`. Consumer specs put
 * `stubEntityEmoji(<their own prefix>)` in the embed title they expect, which
 * pins *which* prefix the service asked about without duplicating the real
 * emoji choice here.
 *
 * Test-only. Do not import from production code.
 */
export function stubEntityEmoji(prefix: ButtonCustomIdPrefix): string {
  return `emoji(${prefix})`;
}

/**
 * A bare `EntityComponentsService` mock with only `getEmojiForPrefix` stubbed,
 * for specs that configure their own `buildEntityComponents` return value. Without
 * the emoji stub, an embed headline built by the service under test would
 * render as `undefined <name>`.
 *
 * Test-only. Do not import from production code.
 */
export function entityComponentsMock(): MockProxy<EntityComponentsService> {
  const entityComponents = mock<EntityComponentsService>();
  entityComponents.getEmojiForPrefix.mockImplementation(stubEntityEmoji);
  return entityComponents;
}

/**
 * An `EntityComponentsService` mock canned to always return no components and
 * no overflow note, regardless of the entries it's given. This is the default
 * stub for specs whose description-rendering tests don't need to configure a
 * component return value at all — they just need `buildEntityComponents` to
 * resolve to something.
 *
 * Test-only. Do not import from production code.
 */
export function nullEntityComponents(): MockProxy<EntityComponentsService> {
  const entityComponents = entityComponentsMock();
  entityComponents.buildEntityComponents.mockResolvedValue({
    components: [],
    overflowNote: undefined,
  });
  return entityComponents;
}

/**
 * What `cannedEntityComponents()` returns, for a spec to find again in the
 * reply. Unrelated to the entries the service under test sends.
 *
 * Test-only. Do not import from production code.
 */
export const CANNED_COMPONENTS: EntityComponents['components'] = [
  {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Primary,
        label: 'canned',
        custom_id: 'canned',
        emoji: STUB_BUTTON_EMOJI,
      },
    ],
  },
];

/**
 * An `EntityComponentsService` mock that returns `CANNED_COMPONENTS` and no
 * overflow note, whatever entries it is given.
 *
 * Test-only. Do not import from production code.
 */
export function cannedEntityComponents(): MockProxy<EntityComponentsService> {
  const entityComponents = entityComponentsMock();
  entityComponents.buildEntityComponents.mockResolvedValue({
    components: CANNED_COMPONENTS,
    overflowNote: undefined,
  });
  return entityComponents;
}

/** An entry a spec expects to be sent to `buildEntityComponents`. */
export function componentEntry(
  customIdPrefix: ButtonCustomIdPrefix,
  entityId: string,
  label: string,
): EntityComponentEntry {
  return { customIdPrefix, entityId, label };
}

/** The entries sent in the first call to a mock's `buildEntityComponents`. */
export function sentEntries(
  entityComponents: MockProxy<EntityComponentsService>,
): EntityComponentEntry[] {
  return defined(entityComponents.buildEntityComponents.mock.calls[0])[0];
}
