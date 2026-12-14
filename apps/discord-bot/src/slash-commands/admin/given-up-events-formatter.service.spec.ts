import type { UnresolvedGameEventGiveUp } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import {
  GivenUpEventsFormatterService,
  MAX_GIVE_UP_ROW_ERROR_LENGTH,
} from './given-up-events-formatter.service';

const OCCURRED_AT = new Date('2026-12-01T10:00:00.000Z');
const GIVEN_UP_AT = new Date('2026-12-02T10:00:00.000Z');
const occurredUnix = OCCURRED_AT.getTime() / 1000;
const givenUpUnix = GIVEN_UP_AT.getTime() / 1000;

function giveUp(
  overrides: Partial<UnresolvedGameEventGiveUp> = {},
): UnresolvedGameEventGiveUp {
  return {
    id: 7,
    subscriber: 'bounty-settlement',
    eventId: 12,
    attempts: 4,
    lastError: 'boom',
    givenUpAt: GIVEN_UP_AT,
    resolvedAt: null,
    resolution: null,
    eventType: 'player_killed',
    eventOrigin: 'tp-import',
    eventOccurredAt: OCCURRED_AT,
    ...overrides,
  };
}

describe('GivenUpEventsFormatterService', () => {
  let service: GivenUpEventsFormatterService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [GivenUpEventsFormatterService],
    }).compile();
    service = moduleRef.get(GivenUpEventsFormatterService);
  });

  it('describes a give-up on two lines', () => {
    expect(service.describe([giveUp()])).toBe(
      `1. \`bounty-settlement\` gave up on \`player_killed\` event 12 (tp-import, <t:${occurredUnix}:f>)\n` +
        `Given up <t:${givenUpUnix}:f> after 4 attempts: boom`,
    );
  });

  it('numbers the rows and separates them with a blank line', () => {
    const description = service.describe([
      giveUp(),
      giveUp({ id: 8, eventId: 13 }),
    ]);

    expect(description.split('\n\n')).toHaveLength(2);
    expect(description).toContain('\n\n2. `bounty-settlement`');
    expect(description).toContain('event 13 (');
  });

  it('puts a multi-line error on one line', () => {
    expect(
      service.describe([giveUp({ lastError: 'first\n  second\tthird ' })]),
    ).toContain('attempts: first second third');
  });

  it('keeps an error exactly at the limit whole', () => {
    const exact = 'x'.repeat(MAX_GIVE_UP_ROW_ERROR_LENGTH);

    expect(service.describe([giveUp({ lastError: exact })])).toMatch(
      new RegExp(`attempts: x{${MAX_GIVE_UP_ROW_ERROR_LENGTH}}$`),
    );
  });

  it('shortens a longer error without splitting a character', () => {
    const prefix = 'x'.repeat(MAX_GIVE_UP_ROW_ERROR_LENGTH - 2);

    expect(
      service.describe([giveUp({ lastError: `${prefix}😀😀😀` })]),
    ).toMatch(new RegExp(`attempts: ${prefix}😀…$`, 'u'));
  });

  it('truncates the whole description to the embed limit as a safety net', () => {
    const rows = Array.from({ length: 10 }, (_, index) =>
      giveUp({ id: index, subscriber: 's'.repeat(1000) }),
    );

    const description = service.describe(rows);

    expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(description.endsWith('…')).toBe(true);
  });
});
