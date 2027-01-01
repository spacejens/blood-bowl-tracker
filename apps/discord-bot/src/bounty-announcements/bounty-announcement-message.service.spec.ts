import type { ActivePlayerBounty } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../deepdive/button-custom-ids';
import { EntityComponentsService } from '../entity-components.service';
import {
  CANNED_COMPONENTS,
  cannedEntityComponents,
  componentEntry,
} from '../entity-components-mock.test-helpers';
import { NumberFormatterService } from '../shared/number-formatter.service';
import { TpLinkLineService } from '../tp-links/tp-link-line.service';
import type { BountyAnnouncement } from './bounty-announcement-message.service';
import { BountyAnnouncementMessageService } from './bounty-announcement-message.service';
import { BountyLinesService } from './bounty-lines.service';
import type { Component } from './bounty-message.test-helpers';
import {
  containerTypes,
  mediaUrls,
  texts,
} from './bounty-message.test-helpers';
import { BountyPayerService } from './bounty-payer.service';

const PLAYER = {
  id: 2,
  name: 'Grim',
  positionName: 'Blitzer',
  teamName: 'Gouged Eyes',
};

function bounty(overrides: Partial<ActivePlayerBounty>): ActivePlayerBounty {
  return {
    id: 1,
    amount: 50000,
    reason: 'Killed our thrower',
    payingTeamId: 4,
    payingTeamName: 'Reavers',
    ...overrides,
  };
}

describe('BountyAnnouncementMessageService', () => {
  let service: BountyAnnouncementMessageService;
  let entityComponents: MockProxy<EntityComponentsService>;

  beforeEach(async () => {
    entityComponents = cannedEntityComponents();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountyAnnouncementMessageService,
        { provide: EntityComponentsService, useValue: entityComponents },
        NumberFormatterService,
        BountyLinesService,
        BountyPayerService,
        TpLinkLineService,
      ],
    }).compile();
    service = moduleRef.get(BountyAnnouncementMessageService);
  });

  const announcement = (
    fields: Partial<BountyAnnouncement>,
  ): BountyAnnouncement => ({
    player: PLAYER,
    bounties: [],
    photoName: undefined,
    tpUrls: undefined,
    ...fields,
  });

  const build = (bounties: ActivePlayerBounty[]) =>
    service.build(announcement({ bounties }));

  it('puts a Show in TP link under the heading', async () => {
    const body = await service.build(
      announcement({
        bounties: [bounty({})],
        tpUrls: ['https://tp.example/roster/r'],
      }),
    );

    expect(texts(body)[0]).toBe(
      '## Wanted: Grim\nBlitzer, Gouged Eyes\n[Show in TP](https://tp.example/roster/r)',
    );
  });

  it('leaves the link out when the message has no room for it', async () => {
    const body = await service.build(
      announcement({
        bounties: [bounty({})],
        tpUrls: [`https://tp.example/${'a'.repeat(3500)}`],
      }),
    );

    expect(texts(body)[0]).toBe('## Wanted: Grim\nBlitzer, Gouged Eyes');
  });

  it('puts every lettered roster link under the heading', async () => {
    const body = await service.build(
      announcement({
        bounties: [bounty({})],
        tpUrls: ['https://tp.example/roster/a', 'https://tp.example/roster/b'],
      }),
    );

    expect(texts(body)[0]).toBe(
      '## Wanted: Grim\nBlitzer, Gouged Eyes\n' +
        'Show in TP: [Roster A](https://tp.example/roster/a) · [Roster B](https://tp.example/roster/b)',
    );
  });

  it('leaves every link out when only some of them would fit', async () => {
    const body = await service.build(
      announcement({
        bounties: [bounty({})],
        tpUrls: [
          `https://tp.example/${'a'.repeat(1800)}`,
          `https://tp.example/${'b'.repeat(1800)}`,
        ],
      }),
    );

    expect(texts(body)[0]).toBe('## Wanted: Grim\nBlitzer, Gouged Eyes');
  });

  it('names an unknown payer a mysterious stranger and links no team for it', async () => {
    const body = await build([
      bounty({ id: 1, payingTeamId: null, payingTeamName: null }),
      bounty({ id: 2, payingTeamId: 4 }),
    ]);

    expect(texts(body)[1]).toBe(
      '- **50,000 gp** from a mysterious stranger: Killed our thrower\n' +
        '- **50,000 gp** from Reavers: Killed our thrower',
    );
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '2', 'Grim'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '4', 'Reavers'),
    ]);
  });

  it('builds a Components V2 message that mentions nobody', async () => {
    const body = await build([bounty({})]);

    expect(body.flags).toBe(MessageFlags.IsComponentsV2);
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).toBeUndefined();
    expect(body.embeds).toBeUndefined();
    const [container] = body.components as unknown as Component[];
    expect(container?.type).toBe(ComponentType.Container);
    expect(container?.components?.map((c) => c.type)).toEqual([
      ComponentType.TextDisplay,
      ComponentType.Separator,
      ComponentType.TextDisplay,
      ComponentType.TextDisplay,
    ]);
  });

  it('shows the player, each bounty in the given order, and the total', async () => {
    const body = await build([
      bounty({ id: 1, amount: 50000, reason: 'Killed our thrower' }),
      bounty({
        id: 2,
        amount: 30000,
        reason: 'Fouled our star',
        payingTeamId: 5,
        payingTeamName: 'Bog Hoppers',
      }),
    ]);

    expect(texts(body)).toEqual([
      '## Wanted: Grim\nBlitzer, Gouged Eyes',
      '- **50,000 gp** from Reavers: Killed our thrower\n' +
        '- **30,000 gp** from Bog Hoppers: Fouled our star',
      '**Total: 80,000 gp** from 2 bounties',
    ]);
  });

  it('puts the links to the player and the paying teams below the container', async () => {
    const body = await build([
      bounty({ id: 1, payingTeamId: 4 }),
      bounty({ id: 2, payingTeamId: 5, payingTeamName: 'Bog Hoppers' }),
    ]);

    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(PLAYER_BUTTON_CUSTOM_ID_PREFIX, '2', 'Grim'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '4', 'Reavers'),
      componentEntry(TEAM_BUTTON_CUSTOM_ID_PREFIX, '5', 'Bog Hoppers'),
    ]);
    expect(body.components?.slice(1)).toEqual(CANNED_COMPONENTS);
  });

  describe('at the edge of the length limit', () => {
    /** Four bounties whose last reason is `extra` characters past fitting exactly. */
    const edge = async (extra: number) => {
      const [heading, , total] = texts(
        await build([1, 2, 3, 4].map((id) => bounty({ id, reason: 'x' }))),
      );
      const budget = 3500 - defined(heading).length - defined(total).length;
      const prefix = '- **50,000 gp** from Reavers: '.length;
      const lastLength = budget - (4 * prefix + 3) - 3000 + extra;
      return [1, 2, 3]
        .map((id) => bounty({ id, reason: 'r'.repeat(1000) }))
        .concat(bounty({ id: 4, reason: 's'.repeat(lastLength) }));
    };

    it('keeps reasons whole when the text fills the limit exactly', async () => {
      const [heading, listText, total] = texts(await build(await edge(0)));
      const list = defined(listText);

      expect(
        defined(heading).length + list.length + defined(total).length,
      ).toBe(3500);
      expect(list.split('\n')[0]).toBe(
        `- **50,000 gp** from Reavers: ${'r'.repeat(1000)}`,
      );
    });

    it('shortens reasons when the text is one character over the limit', async () => {
      const [, list] = texts(await build(await edge(1)));

      expect(list?.split('\n')[0]).toBe(
        `- **50,000 gp** from Reavers: ${'r'.repeat(499)}…`,
      );
    });
  });

  it('adds the overflow note when not every link fits', async () => {
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: CANNED_COMPONENTS,
      overflowNote: '…and 30 more without a link.',
    });

    const total = texts(await build([bounty({ id: 1 }), bounty({ id: 2 })]))[2];

    expect(total).toBe(
      '**Total: 100,000 gp** from 2 bounties\n…and 30 more without a link.',
    );
  });

  it('shows the photo directly under the heading', async () => {
    const body = await service.build(
      announcement({
        bounties: [bounty({})],
        photoName: 'wanted.png',
      }),
    );

    expect(containerTypes(body)).toEqual([
      ComponentType.TextDisplay,
      ComponentType.MediaGallery,
      ComponentType.Separator,
      ComponentType.TextDisplay,
      ComponentType.TextDisplay,
    ]);
    expect(mediaUrls(body)).toEqual(['attachment://wanted.png']);
    expect(texts(body)[0]).toBe('## Wanted: Grim\nBlitzer, Gouged Eyes');
  });

  it('shows no photo without a photo name', async () => {
    expect(mediaUrls(await build([bounty({})]))).toEqual([]);
  });

  describe('forum post title', () => {
    it('names the wanted player and their team', () => {
      expect(service.postTitle('Grim', 'Reavers')).toBe(
        'Wanted: Grim (Reavers)',
      );
    });

    it('keeps a title that fills 100 characters exactly', () => {
      const title = service.postTitle('G'.repeat(82), 'Reavers');

      expect(title).toBe(`Wanted: ${'G'.repeat(82)} (Reavers)`);
      expect(title).toHaveLength(100);
    });

    it('shortens a player name one character too long, keeping the team', () => {
      const title = service.postTitle('G'.repeat(83), 'Reavers');

      expect(title).toBe(`Wanted: ${'G'.repeat(81)}… (Reavers)`);
      expect(title).toHaveLength(100);
    });

    it('counts characters, not UTF-16 code units', () => {
      expect(service.postTitle('𝔊'.repeat(83), 'Reavers')).toBe(
        `Wanted: ${'𝔊'.repeat(81)}… (Reavers)`,
      );
    });

    it('shortens the player name down to a single character', () => {
      const title = service.postTitle('Grim', 'T'.repeat(87));

      expect(title).toBe(`Wanted: G… (${'T'.repeat(87)})`);
      expect(title).toHaveLength(100);
    });

    it('leaves the title whole when not even one character of the name fits', () => {
      expect(service.postTitle('Grim', 'T'.repeat(88))).toBe(
        `Wanted: Grim (${'T'.repeat(88)})`,
      );
    });
  });
});
