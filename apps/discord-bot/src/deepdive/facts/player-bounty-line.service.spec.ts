import type { DeepdiveBounty } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NumberFormatterService } from '../../shared/number-formatter.service';
import { PlayerBountyLineService } from './player-bounty-line.service';

const CHANNEL = { guildId: '100', channelId: '200', holdsPosts: false };
const FORUM = { guildId: '100', channelId: '200', holdsPosts: true };
const LINK = 'https://discord.com/channels/100/200';
const EARLY = new Date('2026-01-01T00:00:00Z');
const LATE = new Date('2026-02-01T00:00:00Z');

/** An active bounty with no message; each test overrides what it is about. */
function bounty(overrides: Partial<DeepdiveBounty>): DeepdiveBounty {
  return {
    amount: 50000,
    outcome: 'active',
    settledAt: null,
    announcementMessageId: null,
    settlementMessageId: null,
    ...overrides,
  };
}

describe('PlayerBountyLineService', () => {
  let service: PlayerBountyLineService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // NumberFormatterService is pure and dependency-free, so it is passed
      // real (CLAUDE.md's pure-chain carve-out) and the specs assert the
      // actual rendered text.
      providers: [PlayerBountyLineService, NumberFormatterService],
    }).compile();
    service = moduleRef.get(PlayerBountyLineService);
  });

  it('totals the active bounties, linked to their announcement', () => {
    expect(
      service.build({
        bounties: [
          bounty({ amount: 50000, announcementMessageId: '300' }),
          bounty({ amount: 25000, announcementMessageId: '300' }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty: [75,000 gp](${LINK}/300)`);
  });

  it('links an active total in a forum to the announcement post itself', () => {
    expect(
      service.build({
        bounties: [bounty({ announcementMessageId: '300' })],
        channel: FORUM,
      }),
    ).toBe('Bounty: [50,000 gp](https://discord.com/channels/100/300)');
  });

  it('links a settlement in a forum to the settlement post itself', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            outcome: 'claimed',
            settledAt: LATE,
            settlementMessageId: '400',
          }),
        ],
        channel: FORUM,
      }),
    ).toBe(
      'Bounty settled: [50,000 gp](https://discord.com/channels/100/400) (claimed)',
    );
  });

  it('shows the active total unlinked without a channel', () => {
    expect(
      service.build({
        bounties: [bounty({ announcementMessageId: '300' })],
        channel: undefined,
      }),
    ).toBe('Bounty: 50,000 gp');
  });

  it('shows the active total unlinked without a stored announcement', () => {
    expect(service.build({ bounties: [bounty({})], channel: CHANNEL })).toBe(
      'Bounty: 50,000 gp',
    );
  });

  it.each([
    ['claimed', 'claimed'],
    ['killed', 'killed'],
    ['escaped_retired', 'escaped'],
    ['escaped_era_ended', 'escaped'],
  ] as const)('describes a %s settlement as %s', (outcome, label) => {
    expect(
      service.build({
        bounties: [
          bounty({
            amount: 30000,
            outcome,
            settledAt: LATE,
            settlementMessageId: '400',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty settled: [30,000 gp](${LINK}/400) (${label})`);
  });

  it('describes only the most recent settlement', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            amount: 10000,
            outcome: 'escaped_retired',
            settledAt: EARLY,
            settlementMessageId: '401',
          }),
          bounty({
            amount: 20000,
            outcome: 'claimed',
            settledAt: LATE,
            settlementMessageId: '402',
          }),
          bounty({
            amount: 5000,
            outcome: 'claimed',
            settledAt: LATE,
            settlementMessageId: '402',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty settled: [25,000 gp](${LINK}/402) (claimed)`);
  });

  it('names no outcome when the summed bounties settled differently', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            amount: 20000,
            outcome: 'claimed',
            settledAt: LATE,
            settlementMessageId: '402',
          }),
          bounty({
            amount: 5000,
            outcome: 'escaped_era_ended',
            settledAt: LATE,
            settlementMessageId: '403',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty settled: [25,000 gp](${LINK}/402)`);
  });

  it('keeps the shared label when both kinds of escape settled together', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            amount: 20000,
            outcome: 'escaped_retired',
            settledAt: LATE,
            settlementMessageId: '402',
          }),
          bounty({
            amount: 5000,
            outcome: 'escaped_era_ended',
            settledAt: LATE,
            settlementMessageId: '402',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty settled: [25,000 gp](${LINK}/402) (escaped)`);
  });

  it('shows a settlement unlinked without a stored message', () => {
    expect(
      service.build({
        bounties: [bounty({ outcome: 'claimed', settledAt: LATE })],
        channel: CHANNEL,
      }),
    ).toBe('Bounty settled: 50,000 gp (claimed)');
  });

  it('shows a settlement unlinked without a channel', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            outcome: 'killed',
            settledAt: LATE,
            settlementMessageId: '400',
          }),
        ],
        channel: undefined,
      }),
    ).toBe('Bounty settled: 50,000 gp (killed)');
  });

  it('names no outcome on an unlinked settlement whose bounties settled differently', () => {
    expect(
      service.build({
        bounties: [
          bounty({ amount: 20000, outcome: 'claimed', settledAt: LATE }),
          bounty({
            amount: 5000,
            outcome: 'escaped_retired',
            settledAt: LATE,
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe('Bounty settled: 25,000 gp');
  });

  it('shows only the most recent unlinked settlement', () => {
    expect(
      service.build({
        bounties: [
          bounty({ amount: 10000, outcome: 'killed', settledAt: EARLY }),
          bounty({
            amount: 30000,
            outcome: 'escaped_era_ended',
            settledAt: LATE,
          }),
        ],
        channel: undefined,
      }),
    ).toBe('Bounty settled: 30,000 gp (escaped)');
  });

  it('shows nothing for removed bounties without a stored message', () => {
    expect(
      service.build({
        bounties: [bounty({ outcome: 'removed', settledAt: LATE })],
        channel: undefined,
      }),
    ).toBeUndefined();
  });

  it('shows only the active line when there are settled bounties too', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            amount: 20000,
            outcome: 'claimed',
            settledAt: LATE,
            settlementMessageId: '400',
          }),
          bounty({ amount: 50000, announcementMessageId: '300' }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty: [50,000 gp](${LINK}/300)`);
  });

  it('ignores removed bounties', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            outcome: 'removed',
            settledAt: LATE,
            settlementMessageId: '400',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBeUndefined();
  });

  it('links to the newest announcement when active bounties hold different ones', () => {
    expect(
      service.build({
        bounties: [
          bounty({ announcementMessageId: '300' }),
          bounty({ announcementMessageId: '301' }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty: [100,000 gp](${LINK}/301)`);
  });

  it('totals the whole latest settlement and links the stored message when only some carry one', () => {
    expect(
      service.build({
        bounties: [
          bounty({ amount: 20000, outcome: 'claimed', settledAt: LATE }),
          bounty({
            amount: 5000,
            outcome: 'claimed',
            settledAt: LATE,
            settlementMessageId: '402',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty settled: [25,000 gp](${LINK}/402) (claimed)`);
  });

  it('leaves a removed bounty out of the active total', () => {
    expect(
      service.build({
        bounties: [
          bounty({ amount: 50000, announcementMessageId: '300' }),
          bounty({
            amount: 9000,
            outcome: 'removed',
            announcementMessageId: '301',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty: [50,000 gp](${LINK}/300)`);
  });

  it('leaves a removed bounty out of the latest settlement', () => {
    expect(
      service.build({
        bounties: [
          bounty({
            amount: 20000,
            outcome: 'claimed',
            settledAt: EARLY,
            settlementMessageId: '401',
          }),
          bounty({
            amount: 9000,
            outcome: 'removed',
            settledAt: LATE,
            settlementMessageId: '402',
          }),
        ],
        channel: CHANNEL,
      }),
    ).toBe(`Bounty settled: [20,000 gp](${LINK}/401) (claimed)`);
  });

  it('shows nothing for a player without bounties', () => {
    expect(service.build({ bounties: [], channel: CHANNEL })).toBeUndefined();
  });
});
