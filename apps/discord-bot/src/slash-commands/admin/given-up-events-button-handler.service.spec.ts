import {
  ADMIN_COMMAND_ROLE_ID,
  CommandDeferralService,
  DiscordClientService,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import type { GameEventReplayOutcome } from '@blood-bowl-tracker/game-events';
import {
  GameEventGiveUpService,
  GameEventReplayService,
} from '@blood-bowl-tracker/game-events';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { ButtonInteraction } from 'discord.js';
import { MessageFlags } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  GIVE_UP_ACCESS_DENIED_MESSAGE,
  GIVE_UP_DISMISS_ALREADY_RESOLVED_MESSAGE,
  GIVE_UP_DISMISS_BUSY_MESSAGE,
  GIVE_UP_DISMISS_DEFERRED_MESSAGE,
  GIVE_UP_REPLAY_ALREADY_RESOLVED_MESSAGE,
  GIVE_UP_REPLAY_BUSY_MESSAGE,
  GIVE_UP_REPLAY_DEFERRED_MESSAGE,
  GIVE_UP_UNKNOWN_SUBSCRIBER_MESSAGE,
  GIVE_UP_UNPARSEABLE_EVENT_MESSAGE,
} from '../../error-messages';
import {
  GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
  GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
} from './admin-custom-ids';
import {
  GivenUpEventsButtonHandlerService,
  MAX_REPLAY_ERROR_LENGTH,
} from './given-up-events-button-handler.service';

const member = { roles: [] } as unknown as ButtonInteraction['member'];
const target = { subscriber: 'bounty-settlement', eventId: 12 };

/** A real click: it can be deferred. */
function click(customId: string): ButtonInteraction {
  return {
    customId,
    member,
    deferReply: vi.fn(),
  } as unknown as ButtonInteraction;
}

/** A recorded click retriggered from /debuginteractions: no deferReply. */
function syntheticClick(customId: string): ButtonInteraction {
  return { customId, member } as unknown as ButtonInteraction;
}

function ephemeral(content: string) {
  return { content, flags: MessageFlags.Ephemeral };
}

/**
 * A freshly compiled handler for a deployment whose admin role id is
 * `adminRoleId` (`undefined` meaning none configured): an input that must
 * exist before construction, hence a factory rather than `beforeEach`.
 */
async function makeService(adminRoleId: string | undefined): Promise<{
  service: GivenUpEventsButtonHandlerService;
  giveUps: MockProxy<GameEventGiveUpService>;
  replays: MockProxy<GameEventReplayService>;
  discordClient: MockProxy<DiscordClientService>;
  memberRoleAccess: MockProxy<MemberRoleAccessService>;
  commandDeferral: MockProxy<CommandDeferralService>;
}> {
  const giveUps = mock<GameEventGiveUpService>();
  const replays = mock<GameEventReplayService>();
  const discordClient = mock<DiscordClientService>();
  const memberRoleAccess = mock<MemberRoleAccessService>();
  const commandDeferral = mock<CommandDeferralService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      GivenUpEventsButtonHandlerService,
      { provide: GameEventGiveUpService, useValue: giveUps },
      { provide: GameEventReplayService, useValue: replays },
      { provide: DiscordClientService, useValue: discordClient },
      { provide: MemberRoleAccessService, useValue: memberRoleAccess },
      { provide: CommandDeferralService, useValue: commandDeferral },
      { provide: ADMIN_COMMAND_ROLE_ID, useValue: adminRoleId },
    ],
  }).compile();
  return {
    service: moduleRef.get(GivenUpEventsButtonHandlerService),
    giveUps,
    replays,
    discordClient,
    memberRoleAccess,
    commandDeferral,
  };
}

describe('GivenUpEventsButtonHandlerService', () => {
  describe('registration', () => {
    it('registers the Replay and Dismiss prefixes and routes them', async () => {
      const { service, discordClient, giveUps, replays } =
        await makeService(undefined);
      giveUps.resolveBounded.mockResolvedValue({
        kind: 'resolved',
        giveUp: { id: 7, ...target },
      });
      replays.replay.mockResolvedValue({ kind: 'replayed', ...target });

      service.onModuleInit();

      const handlers = new Map(
        discordClient.registerButtonHandler.mock.calls.map(
          ([prefix, handler]) => [prefix, handler],
        ),
      );
      expect(handlers.keys().toArray()).toEqual([
        GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
        GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
      ]);
      await handlers.get(GIVE_UP_REPLAY_CUSTOM_ID_PREFIX)?.(
        syntheticClick(`${GIVE_UP_REPLAY_CUSTOM_ID_PREFIX}7`),
      );
      expect(replays.replay).toHaveBeenCalledWith(7);
      await handlers.get(GIVE_UP_DISMISS_CUSTOM_ID_PREFIX)?.(
        syntheticClick(`${GIVE_UP_DISMISS_CUSTOM_ID_PREFIX}7`),
      );
      expect(giveUps.resolveBounded).toHaveBeenCalledWith(7, 'dismissed');
    });
  });

  describe('dismiss', () => {
    const dismissClick = click(`${GIVE_UP_DISMISS_CUSTOM_ID_PREFIX}7`);

    it('dismisses the give-up when no admin role is configured', async () => {
      const { service, giveUps, memberRoleAccess } =
        await makeService(undefined);
      giveUps.resolveBounded.mockResolvedValue({
        kind: 'resolved',
        giveUp: { id: 7, ...target },
      });

      await expect(service.dismiss(dismissClick)).resolves.toEqual(
        ephemeral('Dismissed give-up for `bounty-settlement` on event 12.'),
      );
      expect(giveUps.resolveBounded).toHaveBeenCalledWith(7, 'dismissed');
      expect(memberRoleAccess.hasRole).not.toHaveBeenCalled();
    });

    it('dismisses for a member holding the admin role', async () => {
      const { service, giveUps, memberRoleAccess } =
        await makeService('role-1');
      memberRoleAccess.hasRole.mockReturnValue(true);
      giveUps.resolveBounded.mockResolvedValue({
        kind: 'resolved',
        giveUp: { id: 7, ...target },
      });

      await service.dismiss(dismissClick);

      expect(memberRoleAccess.hasRole).toHaveBeenCalledWith(member, 'role-1');
      expect(giveUps.resolveBounded).toHaveBeenCalledWith(7, 'dismissed');
    });

    it('refuses a member without the admin role', async () => {
      const { service, giveUps, memberRoleAccess } =
        await makeService('role-1');
      memberRoleAccess.hasRole.mockReturnValue(false);

      await expect(service.dismiss(dismissClick)).resolves.toEqual(
        ephemeral(GIVE_UP_ACCESS_DENIED_MESSAGE),
      );
      expect(giveUps.resolveBounded).not.toHaveBeenCalled();
    });

    it('reports a give-up already resolved or gone', async () => {
      const { service, giveUps } = await makeService(undefined);
      giveUps.resolveBounded.mockResolvedValue({ kind: 'not-open' });

      await expect(service.dismiss(dismissClick)).resolves.toEqual(
        ephemeral(GIVE_UP_DISMISS_ALREADY_RESOLVED_MESSAGE),
      );
    });

    it('reports busy when the give-up stays locked by a running replay', async () => {
      const { service, giveUps } = await makeService(undefined);
      giveUps.resolveBounded.mockResolvedValue({ kind: 'busy' });

      await expect(service.dismiss(dismissClick)).resolves.toEqual(
        ephemeral(GIVE_UP_DISMISS_BUSY_MESSAGE),
      );
    });

    it('defers a real click before resolving', async () => {
      const { service, giveUps, commandDeferral } =
        await makeService(undefined);
      giveUps.resolveBounded.mockResolvedValue({
        kind: 'resolved',
        giveUp: { id: 7, ...target },
      });

      await service.dismiss(dismissClick);

      expect(commandDeferral.defer).toHaveBeenCalledWith(dismissClick, {
        name: 'givenupevents',
        deferEphemeral: true,
        deferredMessage: GIVE_UP_DISMISS_DEFERRED_MESSAGE,
      });
      expect(commandDeferral.defer.mock.invocationCallOrder[0]).toBeLessThan(
        defined(giveUps.resolveBounded.mock.invocationCallOrder[0]),
      );
    });

    it('answers a retriggered click without deferring', async () => {
      const { service, giveUps, commandDeferral } =
        await makeService(undefined);
      giveUps.resolveBounded.mockResolvedValue({
        kind: 'resolved',
        giveUp: { id: 7, ...target },
      });

      await service.dismiss(
        syntheticClick(`${GIVE_UP_DISMISS_CUSTOM_ID_PREFIX}7`),
      );

      expect(commandDeferral.defer).not.toHaveBeenCalled();
      expect(giveUps.resolveBounded).toHaveBeenCalledWith(7, 'dismissed');
    });

    it('does not defer a denied click', async () => {
      const { service, memberRoleAccess, commandDeferral } =
        await makeService('role-1');
      memberRoleAccess.hasRole.mockReturnValue(false);

      await service.dismiss(dismissClick);

      expect(commandDeferral.defer).not.toHaveBeenCalled();
    });

    it.each(['', 'abc', '0', '-1', '1.5', '7x', ' '])(
      'treats the malformed id %j as a give-up that no longer exists',
      async (remainder) => {
        const { service, giveUps, commandDeferral } =
          await makeService(undefined);

        await expect(
          service.dismiss(
            click(`${GIVE_UP_DISMISS_CUSTOM_ID_PREFIX}${remainder}`),
          ),
        ).resolves.toEqual(ephemeral(GIVE_UP_DISMISS_ALREADY_RESOLVED_MESSAGE));
        expect(giveUps.resolveBounded).not.toHaveBeenCalled();
        expect(commandDeferral.defer).not.toHaveBeenCalled();
      },
    );
  });

  describe('replay', () => {
    const replayId = `${GIVE_UP_REPLAY_CUSTOM_ID_PREFIX}7`;

    async function replayWith(outcome: GameEventReplayOutcome) {
      const made = await makeService(undefined);
      made.replays.replay.mockResolvedValue(outcome);
      return { ...made, reply: await made.service.replay(click(replayId)) };
    }

    it('defers a real click before replaying', async () => {
      const { service, replays, commandDeferral } =
        await makeService(undefined);
      replays.replay.mockResolvedValue({ kind: 'replayed', ...target });
      const interaction = click(replayId);

      await service.replay(interaction);

      expect(commandDeferral.defer).toHaveBeenCalledWith(interaction, {
        name: 'givenupevents',
        deferEphemeral: true,
        deferredMessage: GIVE_UP_REPLAY_DEFERRED_MESSAGE,
      });
      expect(commandDeferral.defer.mock.invocationCallOrder[0]).toBeLessThan(
        defined(replays.replay.mock.invocationCallOrder[0]),
      );
    });

    it('answers a retriggered click without deferring', async () => {
      const { service, replays, commandDeferral } =
        await makeService(undefined);
      replays.replay.mockResolvedValue({ kind: 'replayed', ...target });

      await service.replay(syntheticClick(replayId));

      expect(commandDeferral.defer).not.toHaveBeenCalled();
      expect(replays.replay).toHaveBeenCalledWith(7);
    });

    it('refuses a member without the admin role, without deferring', async () => {
      const { service, replays, memberRoleAccess, commandDeferral } =
        await makeService('role-1');
      memberRoleAccess.hasRole.mockReturnValue(false);

      await expect(service.replay(click(replayId))).resolves.toEqual(
        ephemeral(GIVE_UP_ACCESS_DENIED_MESSAGE),
      );
      expect(replays.replay).not.toHaveBeenCalled();
      expect(commandDeferral.defer).not.toHaveBeenCalled();
    });

    it('replays for a member holding the admin role', async () => {
      const { service, replays, memberRoleAccess } =
        await makeService('role-1');
      memberRoleAccess.hasRole.mockReturnValue(true);
      replays.replay.mockResolvedValue({ kind: 'replayed', ...target });

      await service.replay(click(replayId));

      expect(replays.replay).toHaveBeenCalledWith(7);
    });

    it('treats a malformed id as a give-up that no longer exists', async () => {
      const { service, replays } = await makeService(undefined);

      await expect(
        service.replay(click(`${GIVE_UP_REPLAY_CUSTOM_ID_PREFIX}abc`)),
      ).resolves.toEqual(ephemeral(GIVE_UP_REPLAY_ALREADY_RESOLVED_MESSAGE));
      expect(replays.replay).not.toHaveBeenCalled();
    });

    it('reports a successful replay', async () => {
      const { reply } = await replayWith({ kind: 'replayed', ...target });

      expect(reply).toEqual(
        ephemeral(
          'Replayed event 12 to `bounty-settlement`; give-up resolved as retried.',
        ),
      );
    });

    it('reports a failed replay with its error and says the give-up is still open', async () => {
      const { reply } = await replayWith({
        kind: 'failed',
        ...target,
        errorMessage: 'still broken',
      });

      expect(reply).toEqual(
        ephemeral(
          'Replaying event 12 to `bounty-settlement` failed, so the give-up is still open:\nstill broken',
        ),
      );
    });

    it('shortens a long failure error', async () => {
      const { reply } = await replayWith({
        kind: 'failed',
        ...target,
        errorMessage: 'x'.repeat(MAX_REPLAY_ERROR_LENGTH + 5),
      });

      expect(reply.content).toMatch(
        new RegExp(`:\\nx{${MAX_REPLAY_ERROR_LENGTH - 1}}…$`, 'v'),
      );
    });

    it('keeps a failure error exactly at the limit whole', async () => {
      const { reply } = await replayWith({
        kind: 'failed',
        ...target,
        errorMessage: 'x'.repeat(MAX_REPLAY_ERROR_LENGTH),
      });

      expect(reply.content).toMatch(
        new RegExp(`:\\nx{${MAX_REPLAY_ERROR_LENGTH}}$`, 'v'),
      );
    });

    it('reports an already resolved give-up', async () => {
      const { reply } = await replayWith({ kind: 'already-resolved' });

      expect(reply).toEqual(ephemeral(GIVE_UP_REPLAY_ALREADY_RESOLVED_MESSAGE));
    });

    it('reports a replay that is already running', async () => {
      const { reply } = await replayWith({ kind: 'busy' });

      expect(reply).toEqual(ephemeral(GIVE_UP_REPLAY_BUSY_MESSAGE));
    });

    it('reports a subscriber no longer registered', async () => {
      const { reply } = await replayWith({
        kind: 'unknown-subscriber',
        ...target,
      });

      expect(reply).toEqual(ephemeral(GIVE_UP_UNKNOWN_SUBSCRIBER_MESSAGE));
    });

    it('reports an event that no longer parses', async () => {
      const { reply } = await replayWith({
        kind: 'unparseable-event',
        ...target,
        reason: 'bad payload',
      });

      expect(reply).toEqual(ephemeral(GIVE_UP_UNPARSEABLE_EVENT_MESSAGE));
    });
  });
});
