import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { APISelectMenuOption } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { ComponentTextService } from '../component-text.service';
import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { EntityComponentsService } from '../entity-components.service';
import {
  entityComponentsMock,
  stubEntityEmoji,
} from '../entity-components-mock.test-helpers';
import { OptionIdService } from '../slash-commands/option-id.service';
import { NominationTextService } from './nomination-text.service';
import { NominationVoteIdsService } from './nomination-vote-ids.service';
import type { VotePickerRequest } from './nomination-vote-picker.service';
import { NominationVotePickerService } from './nomination-vote-picker.service';

/** The rows of a reply, as far as these tests look. */
type Rows = {
  components: {
    custom_id: string;
    label?: string;
    disabled?: boolean;
    placeholder?: string;
    options?: APISelectMenuOption[];
  }[];
}[];

const candidates = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    playerId: index + 1,
    playerName: `Player ${index + 1}`,
    description: 'Blitzer, Reavers, 2026, Jens',
  }));

const request = (
  count: number,
  overrides: Partial<VotePickerRequest> = {},
): VotePickerRequest => ({
  round: { competitionId: 32, round: 'voting' },
  endsAt: new Date('2026-12-29T12:00:00Z'),
  candidates: candidates(count),
  chosenPlayerId: undefined,
  page: 1,
  ...overrides,
});

describe('NominationVotePickerService', () => {
  let service: NominationVotePickerService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationVotePickerService,
        NominationVoteIdsService,
        NominationTextService,
        ComponentTextService,
        OptionIdService,
        {
          provide: EntityComponentsService,
          useValue: entityComponentsMock(),
        },
      ],
    }).compile();
    service = moduleRef.get(NominationVotePickerService);
  });

  const rows = (r: VotePickerRequest) =>
    service.build(r).components as unknown as Rows;

  it('offers the candidates in menus of 25', () => {
    const [first, second, ...rest] = rows(request(26));

    expect(rest).toEqual([]);
    const menu = defined(first?.components[0]);
    expect(menu.custom_id).toBe('nomination-vote:pick:32:voting:1');
    expect(menu.placeholder).toBe('Player 1 to Player 25');
    expect(menu.options).toHaveLength(25);
    expect(menu.options?.[0]).toEqual({
      label: 'Player 1',
      value: '1',
      description: 'Blitzer, Reavers, 2026, Jens',
      emoji: { name: stubEntityEmoji(PLAYER_BUTTON_CUSTOM_ID_PREFIX) },
      default: false,
    });
    expect(second?.components[0]?.options).toHaveLength(1);
  });

  it.each([1, 25])(
    'asks for a player when all %i candidates fit in one menu',
    (count) => {
      expect(rows(request(count))[0]?.components[0]?.placeholder).toBe(
        'Choose a player',
      );
    },
  );

  it.each([
    [26, 1, ['Player 1 to Player 25', 'Player 26 to Player 26']],
    [110, 2, ['Player 101 to Player 110']],
  ])(
    'with %i candidates, the menus on page %i say which players they hold',
    (count, page, expected) => {
      const placeholders = rows(request(count, { page }))
        .map((row) => row.components[0]?.placeholder)
        .filter((placeholder) => placeholder !== undefined);

      expect(placeholders).toEqual(expected);
    },
  );

  it.each([
    [100, 1, 4],
    [101, 1, 5],
    [101, 2, 2],
  ])('with %i candidates, page %i has %i rows', (count, page, expected) => {
    expect(rows(request(count, { page }))).toHaveLength(expected);
  });

  it('has page buttons beyond 100 candidates', () => {
    const firstPage = defined(rows(request(101)).at(-1));
    expect(firstPage.components).toMatchObject([
      { label: 'Previous', disabled: true },
      {
        label: 'Next',
        disabled: false,
        custom_id: 'nomination-vote:page:32:voting:2',
      },
    ]);
    const lastPage = rows(request(101, { page: 2 }));
    expect(lastPage[0]?.components[0]?.custom_id).toBe(
      'nomination-vote:pick:32:voting:5',
    );
    expect(lastPage.at(-1)?.components).toMatchObject([
      { label: 'Previous', disabled: false },
      { label: 'Next', disabled: true },
    ]);
  });

  it('shows the last page when asked for one that is gone', () => {
    expect(
      rows(request(101, { page: 9 }))[0]?.components[0]?.options?.[0]?.value,
    ).toBe('101');
  });

  it('shows the current choice and preselects it', () => {
    const reply = service.build(request(3, { chosenPlayerId: 2 }));

    expect(reply.content).toContain('Your vote: **Player 2**.');
    const [row] = reply.components as unknown as Rows;
    expect(row?.components[0]?.options?.map((o) => o.default)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it.each([
    [undefined, 'You have not voted yet.'],
    [99, 'The player you voted for is no longer a candidate, so vote again.'],
  ])('with choice %s says %j', (chosenPlayerId, text) => {
    expect(service.build(request(3, { chosenPlayerId })).content).toContain(
      text,
    );
  });

  it('cuts names to what a menu allows', () => {
    const [row] = rows(
      request(0, {
        candidates: candidates(26).map(({ playerId }) => ({
          playerId,
          playerName: 'x'.repeat(200),
          description: undefined,
        })),
      }),
    );
    const menu = defined(row?.components[0]);

    expect(menu.options?.[0]?.label).toHaveLength(100);
    expect(menu.options?.[0]).not.toHaveProperty('description');
    expect(menu.placeholder).toMatch(/^x/v);
    expect(defined(menu.placeholder).length).toBeLessThanOrEqual(150);
  });

  it('cuts a placeholder like the option labels', () => {
    const [row] = rows(
      request(0, {
        candidates: candidates(26).map((candidate) => ({
          ...candidate,
          playerName: '🏈'.repeat(60),
        })),
      }),
    );

    expect(row?.components[0]?.placeholder).toBe(`${'🏈'.repeat(49)}…`);
  });

  it('cuts a second line to what a menu allows', () => {
    const [row] = rows(
      request(0, {
        candidates: [
          { playerId: 1, playerName: 'Griff', description: 'x'.repeat(200) },
        ],
      }),
    );

    expect(row?.components[0]?.options?.[0]?.description).toBe(
      `${'x'.repeat(99)}…`,
    );
  });

  it.each([
    ['gives a blank name a zero-width space', '  ', '\u200b'],
    ['trims a name', '  Griff  ', 'Griff'],
    [
      'never splits a surrogate pair in a name',
      `${'x'.repeat(98)}🏈x`,
      `${'x'.repeat(98)}…`,
    ],
  ])('%s', (unused, playerName, expected) => {
    const [row] = rows(
      request(0, {
        candidates: [{ playerId: 1, playerName, description: undefined }],
      }),
    );

    expect(row?.components[0]?.options?.[0]?.label).toBe(expected);
  });

  it('never splits a surrogate pair in a second line', () => {
    const [row] = rows(
      request(0, {
        candidates: [
          {
            playerId: 1,
            playerName: 'Griff',
            description: `${'x'.repeat(98)}🏈x`,
          },
        ],
      }),
    );

    expect(row?.components[0]?.options?.[0]?.description).toBe(
      `${'x'.repeat(98)}…`,
    );
  });
});
