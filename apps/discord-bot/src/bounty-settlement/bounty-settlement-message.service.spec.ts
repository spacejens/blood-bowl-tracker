import type { SettledBountyOutcome } from '@blood-bowl-tracker/domain-enums';
import type { SettledPlayerBounty } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import { BountyLinesService } from '../bounty-announcements/bounty-lines.service';
import {
  containerTypes,
  mediaUrls,
  texts,
} from '../bounty-announcements/bounty-message.test-helpers';
import { BountyPayerService } from '../bounty-announcements/bounty-payer.service';
import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../deepdive/button-custom-ids';
import { PlayerRowButtonService } from '../deepdive/player-row-button.service';
import { EntityComponentsService } from '../entity-components.service';
import {
  CANNED_COMPONENTS,
  cannedEntityComponents,
  componentEntry,
} from '../entity-components-mock.test-helpers';
import { NumberFormatterService } from '../shared/number-formatter.service';
import type { BountySettlement } from './bounty-settlement-message.service';
import { BountySettlementMessageService } from './bounty-settlement-message.service';

const PLAYER = {
  id: 2,
  name: 'Grim',
  positionName: 'Blitzer',
  teamName: 'Gouged Eyes',
};

function bounty(overrides: Partial<SettledPlayerBounty>): SettledPlayerBounty {
  return {
    id: 1,
    amount: 50000,
    reason: 'Killed our thrower',
    payingTeamId: 4,
    payingTeamName: 'Reavers',
    outcome: 'claimed',
    claimingTeamEraId: null,
    claimingPlayerId: null,
    settlementMessageId: null,
    ...overrides,
  };
}

describe('BountySettlementMessageService', () => {
  let service: BountySettlementMessageService;
  let entityComponents: MockProxy<EntityComponentsService>;

  beforeEach(async () => {
    entityComponents = cannedEntityComponents();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountySettlementMessageService,
        { provide: EntityComponentsService, useValue: entityComponents },
        NumberFormatterService,
        BountyLinesService,
        BountyPayerService,
        PlayerRowButtonService,
      ],
    }).compile();
    service = moduleRef.get(BountySettlementMessageService);
  });

  const build = (overrides: Partial<BountySettlement>) =>
    service.build({
      player: PLAYER,
      outcome: 'claimed',
      bounties: [bounty({})],
      claimant: undefined,
      photoName: undefined,
      ...overrides,
    });

  const LINES = [
    '- **50,000 gp** from Reavers: Killed our thrower',
    '**Total: 50,000 gp** from 1 bounty',
  ];

  it('names the claimant team and killer when claimed', async () => {
    const body = await build({
      claimant: {
        teamId: 7,
        teamName: 'Orc Crushers',
        player: {
          id: 9,
          name: 'Bruk',
          positionId: 6,
          positionName: 'Black Orc',
          isStarPlayer: false,
        },
      },
    });

    expect(texts(body)).toEqual([
      '## Bounties claimed: Grim\nBlitzer, Gouged Eyes\n' +
        'Claimed by **Orc Crushers**, killed by Bruk.',
      ...LINES,
    ]);
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '2', 'Grim'),
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '9', 'Bruk'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '4', 'Reavers'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '7', 'Orc Crushers'),
    ]);
    expect(body.components?.slice(1)).toEqual(CANNED_COMPONENTS);
  });

  it('links a star player killer to the star player view, labelled with the star name', async () => {
    const body = await build({
      claimant: {
        teamId: 7,
        teamName: 'Orc Crushers',
        player: {
          id: 9,
          name: 'Morg',
          positionId: 6,
          positionName: 'Morg n Thorg',
          isStarPlayer: true,
        },
      },
    });

    expect(texts(body)[0]).toContain(
      'Claimed by **Orc Crushers**, killed by Morg.',
    );
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '2', 'Grim'),
      componentEntry(STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, '6', 'Morg n Thorg'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '4', 'Reavers'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '7', 'Orc Crushers'),
    ]);
  });

  it('names an unknown payer a mysterious stranger and links no team for it', async () => {
    const body = await build({
      bounties: [bounty({ payingTeamId: null, payingTeamName: null })],
      claimant: { teamId: 7, teamName: 'Orc Crushers', player: undefined },
    });

    expect(texts(body)[1]).toBe(
      '- **50,000 gp** from a mysterious stranger: Killed our thrower',
    );
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '2', 'Grim'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '7', 'Orc Crushers'),
    ]);
  });

  it('names only the claimant team when the killer is unknown', async () => {
    const body = await build({
      claimant: { teamId: 7, teamName: 'Orc Crushers', player: undefined },
    });

    expect(texts(body)[0]).toBe(
      '## Bounties claimed: Grim\nBlitzer, Gouged Eyes\n' +
        'Claimed by **Orc Crushers**.',
    );
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '2', 'Grim'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '4', 'Reavers'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '7', 'Orc Crushers'),
    ]);
  });

  it('says the claimant was not found when claimed without one', async () => {
    expect(texts(await build({}))[0]).toBe(
      '## Bounties claimed: Grim\nBlitzer, Gouged Eyes\n' +
        'The claimant could not be found.',
    );
  });

  it('says the claimant is not yet known when killed', async () => {
    const body = await build({ outcome: 'killed' });

    expect(texts(body)).toEqual([
      '## Bounties claimed: Grim\nBlitzer, Gouged Eyes\n' +
        'Grim is dead. The claimant is not yet known.',
      ...LINES,
    ]);
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '2', 'Grim'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '4', 'Reavers'),
    ]);
  });

  it('says the player retired when they escaped by retiring', async () => {
    expect(texts(await build({ outcome: 'escaped_retired' }))[0]).toBe(
      '## Grim escaped justice and disappeared\nBlitzer, Gouged Eyes\n' +
        'Retired before anyone could claim the bounty.',
    );
  });

  it('says the era ended when they escaped by the era ending', async () => {
    expect(texts(await build({ outcome: 'escaped_era_ended' }))[0]).toBe(
      '## Grim escaped justice and disappeared\nBlitzer, Gouged Eyes\n' +
        'Their era ended with the bounty unclaimed.',
    );
  });

  it('is a Components V2 message that mentions nobody', async () => {
    const body = await build({});

    expect(body.flags).toBe(MessageFlags.IsComponentsV2);
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).toBeUndefined();
  });

  it('keeps a reason mentioning everyone as plain text', async () => {
    const body = await build({
      bounties: [bounty({ reason: '@everyone look out' })],
    });

    expect(texts(body)[1]).toContain('@everyone look out');
    expect(body.allowed_mentions).toEqual({ parse: [] });
  });

  it('fits very long reasons in the length budget', async () => {
    const bounties = [1, 2, 3, 4, 5].map((id) =>
      bounty({ id, reason: 'x'.repeat(5000) }),
    );

    const total = texts(await build({ bounties })).join('').length;

    expect(total).toBeLessThanOrEqual(3500);
  });

  it('adds the overflow note when not every link fits', async () => {
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: CANNED_COMPONENTS,
      overflowNote: '…and 30 more without a link.',
    });

    const total = texts(
      await build({ bounties: [bounty({ id: 1 }), bounty({ id: 2 })] }),
    )[2];

    expect(total).toBe(
      '**Total: 100,000 gp** from 2 bounties\n…and 30 more without a link.',
    );
  });

  it('shows the photo directly under the heading', async () => {
    const body = await build({ photoName: 'wanted.jpg' });

    expect(containerTypes(body)).toEqual([
      ComponentType.TextDisplay,
      ComponentType.MediaGallery,
      ComponentType.Separator,
      ComponentType.TextDisplay,
      ComponentType.TextDisplay,
    ]);
    expect(mediaUrls(body)).toEqual(['attachment://wanted.jpg']);
  });

  it('shows no photo without a photo name', async () => {
    const body = await build({});

    expect(mediaUrls(body)).toEqual([]);
    expect(containerTypes(body)).toEqual([
      ComponentType.TextDisplay,
      ComponentType.Separator,
      ComponentType.TextDisplay,
      ComponentType.TextDisplay,
    ]);
  });

  it.each<[SettledBountyOutcome, string]>([
    ['claimed', 'Bounties claimed: Grim'],
    ['killed', 'Bounties claimed: Grim'],
    ['escaped_retired', 'Escaped justice: Grim'],
    ['escaped_era_ended', 'Escaped justice: Grim'],
  ])('titles a forum post for a %s settlement', (outcome, title) => {
    expect(service.postTitle('Grim', outcome)).toBe(title);
  });
});
