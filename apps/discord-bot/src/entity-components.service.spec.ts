import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { ButtonStyle, ComponentType } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ComponentTextService } from './component-text.service';
import type { ButtonCustomIdPrefix } from './deepdive/button-custom-ids';
import {
  COACH_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
  ERA_BUTTON_CUSTOM_ID_PREFIX,
  LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
  ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  POSITION_BUTTON_CUSTOM_ID_PREFIX,
  RACE_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from './deepdive/button-custom-ids';
import type {
  EntityButtonRow,
  EntityComponentEntry,
  EntitySelectRow,
} from './entity-components.service';
import { EntityComponentsService } from './entity-components.service';
import { EntityOptionDescriptionsService } from './entity-option-descriptions.service';
import { NumberFormatterService } from './shared/number-formatter.service';

function entries(
  count: number,
  customIdPrefix: ButtonCustomIdPrefix = TEAM_BUTTON_CUSTOM_ID_PREFIX,
  firstId = 1,
): EntityComponentEntry[] {
  return Array.from({ length: count }, (unused, index) => ({
    customIdPrefix,
    entityId: String(firstId + index),
    label: `Entity ${firstId + index}`,
  }));
}

/** Discord rejects an empty label; a zero-width space renders as blank but validates. */
const BLANK_LABEL = '\u200b';

/** Mirrors the service's own infix that turns a routing prefix into a menu custom id. */
const SELECT_MENU_CUSTOM_ID_INFIX = 'menu:';

describe('EntityComponentsService', () => {
  let service: EntityComponentsService;
  let optionDescriptions: MockProxy<EntityOptionDescriptionsService>;

  beforeEach(async () => {
    optionDescriptions = mock<EntityOptionDescriptionsService>();
    optionDescriptions.linesFor.mockResolvedValue(new Map());
    const moduleRef = await Test.createTestingModule({
      providers: [
        EntityComponentsService,
        ComponentTextService,
        NumberFormatterService,
        {
          provide: EntityOptionDescriptionsService,
          useValue: optionDescriptions,
        },
      ],
    }).compile();
    service = moduleRef.get(EntityComponentsService);
  });

  it('returns no components and no note for an empty entry list', async () => {
    expect(await service.buildEntityComponents([])).toEqual({
      components: [],
      overflowNote: undefined,
    });
  });

  it.each([
    ['keeps a label at the limit', 'a'.repeat(80), 'a'.repeat(80)],
    ['cuts a longer label', 'a'.repeat(81), `${'a'.repeat(79)}…`],
    [
      'never splits a surrogate pair',
      `${'a'.repeat(78)}😀bb`,
      `${'a'.repeat(78)}…`,
    ],
  ])('%s on a button', async (unused, label, expected) => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label,
      },
    ]);
    const row = defined((components as EntityButtonRow[])[0]);
    expect(row.components[0]?.label).toBe(expected);
  });

  it.each([
    ['keeps a label at the limit', 'a'.repeat(100), 'a'.repeat(100)],
    ['cuts a longer label', 'a'.repeat(101), `${'a'.repeat(99)}…`],
    [
      'never splits a surrogate pair',
      `${'a'.repeat(98)}😀bb`,
      `${'a'.repeat(98)}…`,
    ],
  ])('%s on a select option', async (unused, label, expected) => {
    const [first, ...rest] = entries(26);
    const { components } = await service.buildEntityComponents([
      { ...defined(first), label },
      ...rest,
    ]);
    const row = defined((components as EntitySelectRow[])[0]);
    expect(row.components[0]?.options[0]?.label).toBe(expected);
  });

  it('renders buttons chunked five per action row', async () => {
    const { components, overflowNote } = await service.buildEntityComponents(
      entries(7),
    );
    expect(overflowNote).toBeUndefined();
    expect(components).toHaveLength(2);
    const rows = components as EntityButtonRow[];
    const first = defined(rows[0]);
    const second = defined(rows[1]);
    expect(first.type).toBe(ComponentType.ActionRow);
    expect(first.components).toHaveLength(5);
    expect(second.components).toHaveLength(2);
    expect(first.components[0]).toEqual({
      type: ComponentType.Button,
      style: ButtonStyle.Success,
      label: 'Entity 1',
      custom_id: 'deepdive:team:1',
      emoji: { name: '🛡️' },
    });
  });

  it('gives each destination type its own button colour', async () => {
    // Every destination type except position, league and on-this-date.
    const cases: [ButtonCustomIdPrefix, ButtonStyle][] = [
      [ERA_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Secondary],
      [COMPETITION_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Secondary],
      [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Secondary],
      [TROPHY_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Secondary],
      [COACH_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Success],
      [TEAM_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Success],
      [PLAYER_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Primary],
      [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Danger],
      [RACE_BUTTON_CUSTOM_ID_PREFIX, ButtonStyle.Success],
    ];
    const { components } = await service.buildEntityComponents(
      cases.map(([customIdPrefix], index) => ({
        customIdPrefix,
        entityId: String(index + 1),
        label: `Entity ${index + 1}`,
      })),
    );
    const buttons = (components as EntityButtonRow[]).flatMap(
      (row) => row.components,
    );
    expect(buttons.map((button) => [button.custom_id, button.style])).toEqual(
      cases.map(([customIdPrefix, style], index) => [
        `${customIdPrefix}${index + 1}`,
        style,
      ]),
    );
  });

  it('gives each destination type its own button emoji', async () => {
    // Every destination type except position, league and on-this-date.
    const cases: [ButtonCustomIdPrefix, string][] = [
      [ERA_BUTTON_CUSTOM_ID_PREFIX, '🕰️'],
      [COACH_BUTTON_CUSTOM_ID_PREFIX, '📋'],
      [TEAM_BUTTON_CUSTOM_ID_PREFIX, '🛡️'],
      [PLAYER_BUTTON_CUSTOM_ID_PREFIX, '🎽'],
      [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, '⭐'],
      [RACE_BUTTON_CUSTOM_ID_PREFIX, '🧬'],
      [COMPETITION_BUTTON_CUSTOM_ID_PREFIX, '🏟️'],
      [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX, '🔁'],
      [TROPHY_BUTTON_CUSTOM_ID_PREFIX, '🏆'],
    ];
    const { components } = await service.buildEntityComponents(
      cases.map(([customIdPrefix], index) => ({
        customIdPrefix,
        entityId: String(index + 1),
        label: `Entity ${index + 1}`,
      })),
    );
    const buttons = (components as EntityButtonRow[]).flatMap(
      (row) => row.components,
    );
    expect(
      buttons.map((button) => [button.custom_id, button.emoji.name]),
    ).toEqual(
      cases.map(([customIdPrefix, emojiName], index) => [
        `${customIdPrefix}${index + 1}`,
        emojiName,
      ]),
    );
  });

  it('returns each destination type its own emoji for a prefix', () => {
    // One case per destination type.
    const cases: [ButtonCustomIdPrefix, string][] = [
      [ERA_BUTTON_CUSTOM_ID_PREFIX, '🕰️'],
      [COACH_BUTTON_CUSTOM_ID_PREFIX, '📋'],
      [TEAM_BUTTON_CUSTOM_ID_PREFIX, '🛡️'],
      [PLAYER_BUTTON_CUSTOM_ID_PREFIX, '🎽'],
      [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, '⭐'],
      [RACE_BUTTON_CUSTOM_ID_PREFIX, '🧬'],
      [COMPETITION_BUTTON_CUSTOM_ID_PREFIX, '🏟️'],
      [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX, '🔁'],
      [TROPHY_BUTTON_CUSTOM_ID_PREFIX, '🏆'],
    ];
    expect(
      cases.map(([customIdPrefix]) => [
        customIdPrefix,
        service.getEmojiForPrefix(customIdPrefix),
      ]),
    ).toEqual(cases);
  });

  it('drops duplicate entries, keeping the first occurrence', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'First',
      },
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'Duplicate',
      },
      {
        customIdPrefix: ERA_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'Different prefix',
      },
    ]);
    const [row] = components as EntityButtonRow[];
    expect(row?.components.map((button) => button.label)).toEqual([
      'First',
      'Different prefix',
    ]);
  });

  it('keeps the order of the entries across kinds, minus duplicates', async () => {
    const { components } = await service.buildEntityComponents([
      ...entries(1, PLAYER_BUTTON_CUSTOM_ID_PREFIX, 2),
      ...entries(2, TEAM_BUTTON_CUSTOM_ID_PREFIX, 4),
      ...entries(1, STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, 6),
      ...entries(1, TEAM_BUTTON_CUSTOM_ID_PREFIX, 4),
    ]);
    const [row] = components as EntityButtonRow[];
    expect(row?.components.map((button) => button.custom_id)).toEqual([
      'deepdive:player:2',
      'deepdive:team:4',
      'deepdive:team:5',
      'deepdive:star-player:6',
    ]);
  });

  it('still renders buttons at exactly 25 entries', async () => {
    const { components, overflowNote } = await service.buildEntityComponents(
      entries(25),
    );
    expect(overflowNote).toBeUndefined();
    expect(components).toHaveLength(5);
    for (const row of components as EntityButtonRow[]) {
      expect(row.components[0]?.type).toBe(ComponentType.Button);
      expect(row.components).toHaveLength(5);
    }
  });

  it('switches to select menus at 26 entries', async () => {
    const { components, overflowNote } = await service.buildEntityComponents(
      entries(26),
    );
    expect(overflowNote).toBeUndefined();
    expect(components).toHaveLength(2);
    const [first, secondRow] = components as EntitySelectRow[];
    expect(first).toEqual({
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.StringSelect,
          custom_id: 'deepdive:team:menu:0',
          placeholder: 'Choose a team (part 1 of 2)',
          options: entries(25).map((entry) => ({
            label: entry.label,
            value: entry.entityId,
            emoji: { name: '🛡️' },
          })),
        },
      ],
    });
    const secondMenu = defined(secondRow?.components[0]);
    expect(secondMenu.custom_id).toBe('deepdive:team:menu:1');
    expect(secondMenu.placeholder).toBe('Choose a team (part 2 of 2)');
    expect(secondMenu.options).toEqual([
      { label: 'Entity 26', value: '26', emoji: { name: '🛡️' } },
    ]);
  });

  it('fills five select menus at exactly 125 entries with no note', async () => {
    const { components, overflowNote } = await service.buildEntityComponents(
      entries(125),
    );
    expect(overflowNote).toBeUndefined();
    expect(components).toHaveLength(5);
    const rows = components as EntitySelectRow[];
    expect(rows.map((row) => row.components[0]?.custom_id)).toEqual([
      'deepdive:team:menu:0',
      'deepdive:team:menu:1',
      'deepdive:team:menu:2',
      'deepdive:team:menu:3',
      'deepdive:team:menu:4',
    ]);
    expect(rows.at(-1)?.components[0]?.options.at(-1)).toEqual({
      label: 'Entity 125',
      value: '125',
      emoji: { name: '🛡️' },
    });
  });

  it('truncates past 125 entries and reports the remainder in a note', async () => {
    const { components, overflowNote } = await service.buildEntityComponents(
      entries(126),
    );
    expect(components).toHaveLength(5);
    expect(overflowNote).toBe('…and 1 more without a link.');
  });

  it('groups a remainder of a thousand or more in the overflow note', async () => {
    const { overflowNote } = await service.buildEntityComponents(entries(1359));
    expect(overflowNote).toBe('…and 1,234 more without a link.');
  });

  it('gives each customId prefix its own select menu, in first-appearance order', async () => {
    const { components, overflowNote } = await service.buildEntityComponents([
      {
        customIdPrefix: ERA_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '9',
        label: 'tLoEG First',
      },
      ...entries(30),
    ]);
    expect(overflowNote).toBeUndefined();
    const rows = components as EntitySelectRow[];
    expect(rows).toHaveLength(3);
    const eraMenu = defined(rows[0]?.components[0]);
    expect(eraMenu.custom_id).toBe('deepdive:era:menu:0');
    expect(eraMenu.options).toEqual([
      { label: 'tLoEG First', value: '9', emoji: { name: '🕰️' } },
    ]);
    expect(rows[1]?.components[0]?.custom_id).toBe('deepdive:team:menu:1');
    const lastMenu = defined(rows[2]?.components[0]);
    expect(lastMenu.custom_id).toBe('deepdive:team:menu:2');
    expect(lastMenu.options).toHaveLength(5);
    expect(rows.map((row) => row.components[0]?.placeholder)).toEqual([
      'Choose an era',
      'Choose a team (part 1 of 2)',
      'Choose a team (part 2 of 2)',
    ]);
  });

  it('names the kind of entry in each select-menu placeholder', async () => {
    // 26 entries of one prefix force the select-menu path and split into two
    // menus, both carrying the noun.
    const cases: [ButtonCustomIdPrefix, string][] = [
      [ERA_BUTTON_CUSTOM_ID_PREFIX, 'an era'],
      [COACH_BUTTON_CUSTOM_ID_PREFIX, 'a coach'],
      [TEAM_BUTTON_CUSTOM_ID_PREFIX, 'a team'],
      [PLAYER_BUTTON_CUSTOM_ID_PREFIX, 'a player'],
      [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, 'a star player'],
      [RACE_BUTTON_CUSTOM_ID_PREFIX, 'a race'],
      [POSITION_BUTTON_CUSTOM_ID_PREFIX, 'a position'],
      [COMPETITION_BUTTON_CUSTOM_ID_PREFIX, 'a competition'],
      [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX, 'a competition group'],
      [LEAGUE_BUTTON_CUSTOM_ID_PREFIX, 'a league'],
      [TROPHY_BUTTON_CUSTOM_ID_PREFIX, 'a trophy'],
      [ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX, 'a date'],
    ];
    for (const [customIdPrefix, kind] of cases) {
      const { components } = await service.buildEntityComponents(
        entries(26, customIdPrefix),
      );
      expect(
        (components as EntitySelectRow[]).map(
          (row) => row.components[0]?.placeholder,
        ),
      ).toEqual([
        `Choose ${kind} (part 1 of 2)`,
        `Choose ${kind} (part 2 of 2)`,
      ]);
    }
  });

  it('counts entries dropped when prefix groups exhaust the five action rows', async () => {
    const { components, overflowNote } = await service.buildEntityComponents([
      {
        customIdPrefix: ERA_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '9',
        label: 'tLoEG First',
      },
      ...entries(120),
    ]);
    // One row goes to the era menu, leaving four rows (100 options) for teams.
    expect(components).toHaveLength(5);
    expect(overflowNote).toBe('…and 20 more without a link.');
  });

  it('falls back to a non-breaking space for an empty button label', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: '',
      },
    ]);
    const [row] = components as EntityButtonRow[];
    expect(row?.components[0]).toEqual({
      type: ComponentType.Button,
      style: ButtonStyle.Success,
      label: BLANK_LABEL,
      custom_id: 'deepdive:team:1',
      emoji: { name: '🛡️' },
    });
  });

  it('treats a whitespace-only button label as blank', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: '   ',
      },
    ]);
    const [row] = components as EntityButtonRow[];
    expect(row?.components[0]?.label).toBe(BLANK_LABEL);
  });

  it('trims incidental whitespace around a real button label', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: '  Bob  ',
      },
    ]);
    const [row] = components as EntityButtonRow[];
    expect(row?.components[0]?.label).toBe('Bob');
  });

  it('leaves an ordinary button label untouched', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'Entity 1',
      },
    ]);
    const [row] = components as EntityButtonRow[];
    expect(row?.components[0]?.label).toBe('Entity 1');
  });

  it('falls back to a non-breaking space for a blank select-menu option too', async () => {
    // 26 entries forces the select-menu path; the blank one lands in menu 1.
    const { components, overflowNote } = await service.buildEntityComponents([
      ...entries(25),
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '26',
        label: '',
      },
    ]);
    expect(overflowNote).toBeUndefined();
    const rows = components as EntitySelectRow[];
    expect(rows[1]?.components[0]?.options).toEqual([
      { label: BLANK_LABEL, value: '26', emoji: { name: '🛡️' } },
    ]);
  });

  it('gives each destination type its own select-menu option emoji', async () => {
    // 26+ entries forces the select-menu path, and each destination type then
    // gets its own menu. Discord caps a message at five action rows, so the
    // types are checked in batches.
    const batches: [ButtonCustomIdPrefix, string][][] = [
      [
        [ERA_BUTTON_CUSTOM_ID_PREFIX, '🕰️'],
        [COACH_BUTTON_CUSTOM_ID_PREFIX, '📋'],
        [TEAM_BUTTON_CUSTOM_ID_PREFIX, '🛡️'],
        [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX, '🔁'],
      ],
      [
        [PLAYER_BUTTON_CUSTOM_ID_PREFIX, '🎽'],
        [RACE_BUTTON_CUSTOM_ID_PREFIX, '🧬'],
        [COMPETITION_BUTTON_CUSTOM_ID_PREFIX, '🏟️'],
        [TROPHY_BUTTON_CUSTOM_ID_PREFIX, '🏆'],
      ],
      [
        [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, '⭐'],
        [POSITION_BUTTON_CUSTOM_ID_PREFIX, '🏃'],
        [LEAGUE_BUTTON_CUSTOM_ID_PREFIX, '🏛️'],
        [ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX, '📅'],
      ],
    ];
    for (const cases of batches) {
      const lastPrefix = defined(cases[cases.length - 1])[0];
      const { components, overflowNote } = await service.buildEntityComponents([
        ...cases.map(([customIdPrefix], index) => ({
          customIdPrefix,
          entityId: String(index + 1),
          label: `Entity ${index + 1}`,
        })),
        // Pad past the 25-entry button cap without adding another menu group.
        ...entries(24, lastPrefix, 100),
      ]);
      expect(overflowNote).toBeUndefined();
      const rows = components as EntitySelectRow[];
      expect(
        rows.map((row) => {
          const menu = defined(row.components[0]);
          return [
            menu.custom_id,
            // Every option in a menu, not just the first, so a mapping bug
            // that only affects later options in a group can't slip through.
            menu.options.map((option) => option.emoji.name),
          ];
        }),
      ).toEqual(
        cases.map(([customIdPrefix, emojiName], index) => [
          `${customIdPrefix}${SELECT_MENU_CUSTOM_ID_INFIX}${index}`,
          Array(defined(rows[index]?.components[0]).options.length).fill(
            emojiName,
          ),
        ]),
      );
    }
  });

  it('gives league entries the container style and the institution emoji', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '7',
        label: 'tLoEG',
      },
    ]);

    const [row] = components as EntityButtonRow[];
    const [button] = defined(row).components;
    expect(button?.style).toBe(ButtonStyle.Secondary);
    expect(button?.custom_id).toBe('deepdive:league:7');
    expect(service.getEmojiForPrefix(LEAGUE_BUTTON_CUSTOM_ID_PREFIX)).toBe(
      '🏛️',
    );
  });

  it('styles a date button as a secondary, like the other container types', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '02-29',
        label: 'February 29',
      },
    ]);
    const [row] = components as EntityButtonRow[];
    const button = defined(row?.components[0]);
    expect(button.style).toBe(ButtonStyle.Secondary);
    expect(button.custom_id).toBe('onthisdate:02-29');
  });

  it('gives a date button the calendar emoji', () => {
    expect(
      service.getEmojiForPrefix(ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX),
    ).toBe('📅');
  });

  it('gives position buttons the who-played Success style and the runner emoji', async () => {
    const { components } = await service.buildEntityComponents([
      {
        customIdPrefix: POSITION_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '4',
        label: 'Blitzer',
      },
    ]);

    expect(components).toEqual([
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Success,
            label: 'Blitzer',
            custom_id: 'deepdive:position:4',
            emoji: { name: '🏃' },
          },
        ],
      },
    ]);
  });

  it('reports the position emoji through getEmojiForPrefix', () => {
    expect(service.getEmojiForPrefix(POSITION_BUTTON_CUSTOM_ID_PREFIX)).toBe(
      '🏃',
    );
  });

  describe('second lines of select options', () => {
    const optionsOf = (rows: unknown[]) =>
      (rows as EntitySelectRow[]).flatMap(
        (row) => row.components[0]?.options ?? [],
      );

    it('attaches each line to the option of its kind and id', async () => {
      optionDescriptions.linesFor.mockResolvedValue(
        new Map([
          [
            PLAYER_BUTTON_CUSTOM_ID_PREFIX,
            new Map([['2', 'Blitzer, Reavers']]),
          ],
          [
            STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
            new Map([['1', 'Never hired']]),
          ],
        ]),
      );

      const { components } = await service.buildEntityComponents([
        ...entries(25, PLAYER_BUTTON_CUSTOM_ID_PREFIX),
        ...entries(2, STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX),
      ]);

      const options = optionsOf(components);
      expect(options[1]).toEqual({
        label: 'Entity 2',
        value: '2',
        description: 'Blitzer, Reavers',
        emoji: { name: '🎽' },
      });
      expect(options[25]?.description).toBe('Never hired');
      const others = options.filter(
        (option, index) => ![1, 25].includes(index),
      );
      expect(others).toHaveLength(25);
      for (const option of others) {
        expect(option).not.toHaveProperty('description');
      }
    });

    it.each([
      ['keeps a line at the limit', 'a'.repeat(100), 'a'.repeat(100)],
      ['cuts a longer line', 'a'.repeat(101), `${'a'.repeat(99)}…`],
    ])('%s', async (unused, line, expected) => {
      optionDescriptions.linesFor.mockResolvedValue(
        new Map([[PLAYER_BUTTON_CUSTOM_ID_PREFIX, new Map([['1', line]])]]),
      );

      const { components } = await service.buildEntityComponents(
        entries(26, PLAYER_BUTTON_CUSTOM_ID_PREFIX),
      );

      expect(optionsOf(components)[0]?.description).toBe(expected);
    });

    it('looks nothing up for a list shown as buttons', async () => {
      await service.buildEntityComponents(
        entries(25, PLAYER_BUTTON_CUSTOM_ID_PREFIX),
      );

      expect(optionDescriptions.linesFor).not.toHaveBeenCalled();
    });

    it('looks up only the options it renders, all at once', async () => {
      await service.buildEntityComponents([
        ...entries(1, STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX),
        ...entries(120, PLAYER_BUTTON_CUSTOM_ID_PREFIX),
      ]);

      // The star's menu leaves four, so 100 of the players.
      expect(optionDescriptions.linesFor.mock.calls).toEqual([
        [
          [
            ...entries(1, STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX),
            ...entries(100, PLAYER_BUTTON_CUSTOM_ID_PREFIX),
          ],
        ],
      ]);
    });
  });
});
