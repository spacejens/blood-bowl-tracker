import type { MessagePhoto } from '@blood-bowl-tracker/discord-client';
import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type {
  PlayerDetail,
  SettledPlayerBounty,
} from '@blood-bowl-tracker/game-data-queries';
import {
  BountiesQueriesService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BountyAnnouncementService } from '../bounty-announcements/bounty-announcement.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { BountySettlementAnnouncerService } from './bounty-settlement-announcer.service';
import { BountySettlementMessageService } from './bounty-settlement-message.service';

export const SETTLED_AT = new Date('2026-12-01T18:30:00Z');

export const PLAYER = {
  id: 2,
  name: 'Grim',
  positionName: 'Blitzer',
  teamName: 'Bashers',
} as PlayerDetail;

/** The player as the settlement message is given it. */
export const MESSAGE_PLAYER = {
  id: 2,
  name: 'Grim',
  positionName: 'Blitzer',
  teamName: 'Bashers',
};

export const BODY: RESTPostAPIChannelMessageJSONBody = { content: 'built' };
export const TITLE = 'Bounties claimed: Grim';

export const PHOTO: MessagePhoto = {
  name: 'wanted.png',
  data: Buffer.from('png'),
};

/** A settled bounty of the player; fields override the claimed defaults. */
export function settledBounty(
  fields: Partial<SettledPlayerBounty> & { id: number },
): SettledPlayerBounty {
  return {
    amount: 50000,
    reason: 'Killed our thrower',
    payingTeamId: 4,
    payingTeamName: 'Reavers',
    outcome: 'claimed',
    claimingTeamEraId: 30,
    claimingPlayerId: 9,
    settlementMessageId: null,
    ...fields,
  };
}

export interface AnnouncerHarness {
  service: BountySettlementAnnouncerService;
  config: MockProxy<DiscordBotConfigService>;
  bountiesQueries: MockProxy<BountiesQueriesService>;
  bounties: MockProxy<BountiesService>;
  players: MockProxy<PlayersQueriesService>;
  announcements: MockProxy<BountyAnnouncementService>;
  channelMessages: MockProxy<ChannelMessageService>;
  message: MockProxy<BountySettlementMessageService>;
  errorLog: MockProxy<ErrorLogService>;
}

/**
 * The announcer with every collaborator mocked, stubbed for the common case:
 * a bounties channel `900`, the player found, no wanted announcement or
 * photo, the wanted announcement taken down, nothing settled until a test
 * says so, and every Discord call and store succeeding.
 */
export async function createAnnouncerHarness(): Promise<AnnouncerHarness> {
  const harness = {
    config: mock<DiscordBotConfigService>(),
    bountiesQueries: mock<BountiesQueriesService>(),
    bounties: mock<BountiesService>(),
    players: mock<PlayersQueriesService>(),
    announcements: mock<BountyAnnouncementService>(),
    channelMessages: mock<ChannelMessageService>(),
    message: mock<BountySettlementMessageService>(),
    errorLog: mock<ErrorLogService>(),
  };
  const moduleRef = await Test.createTestingModule({
    providers: [
      BountySettlementAnnouncerService,
      { provide: DiscordBotConfigService, useValue: harness.config },
      { provide: BountiesQueriesService, useValue: harness.bountiesQueries },
      { provide: BountiesService, useValue: harness.bounties },
      { provide: PlayersQueriesService, useValue: harness.players },
      { provide: BountyAnnouncementService, useValue: harness.announcements },
      { provide: ChannelMessageService, useValue: harness.channelMessages },
      { provide: BountySettlementMessageService, useValue: harness.message },
      { provide: ErrorLogService, useValue: harness.errorLog },
    ],
  }).compile();
  harness.config.getBountiesDiscordChannelId.mockReturnValue('900');
  harness.bountiesQueries.findSettledAt.mockResolvedValue([]);
  harness.announcements.refresh.mockResolvedValue('updated');
  harness.players.findById.mockResolvedValue(PLAYER);
  harness.message.build.mockResolvedValue(BODY);
  harness.message.postTitle.mockReturnValue(TITLE);
  harness.channelMessages.postMessage.mockResolvedValue('222');
  harness.channelMessages.deleteMessage.mockResolvedValue(undefined);
  harness.bounties.setSettlementMessageId.mockResolvedValue(undefined);
  harness.bountiesQueries.findAnnouncementMessageId.mockResolvedValue(
    undefined,
  );
  harness.channelMessages.readPhoto.mockResolvedValue(undefined);
  return {
    ...harness,
    service: moduleRef.get(BountySettlementAnnouncerService),
  };
}
