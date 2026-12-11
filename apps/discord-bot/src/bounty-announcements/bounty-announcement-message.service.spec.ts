import type { ActivePlayerBounty } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../deepdive/button-custom-ids';
import { EntityComponentsService } from '../entity-components.service';
import { NumberFormatterService } from '../shared/number-formatter.service';
import type { BountyAnnouncement } from './bounty-announcement-message.service';
import { BountyAnnouncementMessageService } from './bounty-announcement-message.service';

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

interface Component {
  type: ComponentType;
  content?: string;
  components?: Component[];
  custom_id?: string;
}

/** The text displays inside the message's container, in order. */
function texts(body: RESTPostAPIChannelMessageJSONBody): string[] {
  const [container] = body.components as unknown as Component[];
  return (container.components ?? [])
    .filter((component) => component.type === ComponentType.TextDisplay)
    .map((component) => component.content ?? '');
}

/** The custom ids of every button or select menu below the container. */
function linkIds(body: RESTPostAPIChannelMessageJSONBody): string[] {
  const [, ...rows] = body.components as unknown as Component[];
  return rows.flatMap((row) =>
    (row.components ?? []).map((component) => component.custom_id ?? ''),
  );
}

describe('BountyAnnouncementMessageService', () => {
  let service: BountyAnnouncementMessageService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountyAnnouncementMessageService,
        EntityComponentsService,
        NumberFormatterService,
      ],
    }).compile();
    service = moduleRef.get(BountyAnnouncementMessageService);
  });

  const build = (bounties: ActivePlayerBounty[]) =>
    service.build({ player: PLAYER, bounties } satisfies BountyAnnouncement);

  it('builds a Components V2 message that mentions nobody', () => {
    const body = build([bounty({})]);

    expect(body.flags).toBe(MessageFlags.IsComponentsV2);
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).toBeUndefined();
    expect(body.embeds).toBeUndefined();
    const [container] = body.components as unknown as Component[];
    expect(container.type).toBe(ComponentType.Container);
    expect(container.components?.map((c) => c.type)).toEqual([
      ComponentType.TextDisplay,
      ComponentType.Separator,
      ComponentType.TextDisplay,
      ComponentType.TextDisplay,
    ]);
  });

  it('shows the player, each bounty in the given order, and the total', () => {
    const body = build([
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

  it('counts a single bounty in the singular', () => {
    expect(texts(build([bounty({})]))[2]).toBe(
      '**Total: 50,000 gp** from 1 bounty',
    );
  });

  it('links the player and each distinct paying team, once each', () => {
    const body = build([
      bounty({ id: 1, payingTeamId: 4 }),
      bounty({ id: 2, payingTeamId: 5, payingTeamName: 'Bog Hoppers' }),
      bounty({ id: 3, payingTeamId: 4 }),
    ]);

    expect(linkIds(body)).toEqual([
      `${PLAYER_BUTTON_CUSTOM_ID_PREFIX}2`,
      `${TEAM_BUTTON_CUSTOM_ID_PREFIX}4`,
      `${TEAM_BUTTON_CUSTOM_ID_PREFIX}5`,
    ]);
  });

  it('keeps reasons whole when everything fits', () => {
    const reason = 'r'.repeat(1000);

    expect(texts(build([bounty({ reason })]))[1]).toBe(
      `- **50,000 gp** from Reavers: ${reason}`,
    );
  });

  it('shortens every reason to the longest length at which all fit', () => {
    const bounties = [1, 2, 3, 4, 5].map((id) =>
      bounty({ id, reason: 'r'.repeat(1000) }),
    );

    const lines = texts(build(bounties))[1].split('\n');

    expect(lines).toHaveLength(5);
    for (const line of lines) {
      expect(line).toBe(`- **50,000 gp** from Reavers: ${'r'.repeat(499)}…`);
    }
  });

  it('collapses trailing bounties when even short reasons do not fit, keeping the total', () => {
    const bounties = Array.from({ length: 40 }, (_, index) =>
      bounty({ id: index + 1, amount: 1000, reason: 'r'.repeat(1000) }),
    );

    const [heading, list, total] = texts(build(bounties));
    const lines = list.split('\n');
    const kept = lines.slice(0, -1);
    const more = /^…and (\d+) more\.$/.exec(lines[lines.length - 1]);

    expect(more).not.toBeNull();
    expect(kept.length + Number(more?.[1])).toBe(40);
    for (const line of kept) {
      expect(line).toBe(`- **1,000 gp** from Reavers: ${'r'.repeat(124)}…`);
    }
    expect(total).toBe('**Total: 40,000 gp** from 40 bounties');
    expect(heading.length + list.length + total.length).toBeLessThanOrEqual(
      3500,
    );
    // As many lines as fit: one more would not.
    const oneMore = [...kept, lines[0], lines[lines.length - 1]].join('\n');
    expect(heading.length + oneMore.length + total.length).toBeGreaterThan(
      3500,
    );
  });

  it('adds the overflow note when not every link fits', () => {
    const bounties = Array.from({ length: 130 }, (_, index) =>
      bounty({
        id: index + 1,
        amount: 1,
        reason: 'x',
        payingTeamId: index + 100,
        payingTeamName: `Team ${index}`,
      }),
    );

    const total = texts(build(bounties))[2];

    expect(total).toBe(
      '**Total: 130 gp** from 130 bounties\n…and 30 more without a link.',
    );
  });
});
