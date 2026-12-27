import type { UnresolvedGameEventGiveUp } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { NumberFormatterService } from '../../shared/number-formatter.service';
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
      providers: [GivenUpEventsFormatterService, NumberFormatterService],
    }).compile();
    service = moduleRef.get(GivenUpEventsFormatterService);
  });

  it('describes a give-up on two lines', () => {
    expect(service.select([giveUp()]).description).toBe(
      `1. \`bounty-settlement\` gave up on \`player_killed\` event 12 (tp-import, <t:${occurredUnix}:f>)\n` +
        `Given up <t:${givenUpUnix}:f> after 4 attempts: boom`,
    );
  });

  it('says "attempt" when it gave up after a single attempt', () => {
    expect(service.select([giveUp({ attempts: 1 })]).description).toContain(
      'after 1 attempt: boom',
    );
  });

  it('numbers the rows and separates them with a blank line', () => {
    const { description } = service.select([
      giveUp(),
      giveUp({ id: 8, eventId: 13 }),
    ]);

    expect(description.split('\n\n')).toHaveLength(2);
    expect(description).toContain('\n\n2. `bounty-settlement`');
    expect(description).toContain('event 13 (');
  });

  it('puts a multi-line error on one line', () => {
    expect(
      service.select([giveUp({ lastError: 'first\n  second\tthird ' })])
        .description,
    ).toContain('attempts: first second third');
  });

  it('keeps an error exactly at the limit whole', () => {
    const exact = 'x'.repeat(MAX_GIVE_UP_ROW_ERROR_LENGTH);

    expect(service.select([giveUp({ lastError: exact })]).description).toMatch(
      new RegExp(`attempts: x{${MAX_GIVE_UP_ROW_ERROR_LENGTH}}$`, 'v'),
    );
  });

  it('shortens a longer error without splitting a character', () => {
    const prefix = 'x'.repeat(MAX_GIVE_UP_ROW_ERROR_LENGTH - 2);

    expect(
      service.select([giveUp({ lastError: `${prefix}😀😀😀` })]).description,
    ).toMatch(new RegExp(`attempts: ${prefix}😀…$`, 'v'));
  });

  it('shows every row when they all fit', () => {
    const giveUps = [giveUp(), giveUp({ id: 8, eventId: 13 })];

    expect(service.select(giveUps).shown).toEqual(giveUps);
  });

  it('keeps only the leading rows that fit whole, never cutting a row', () => {
    const emoji = '😀'.repeat(MAX_GIVE_UP_ROW_ERROR_LENGTH);
    const giveUps = Array.from({ length: 10 }, (_, index) =>
      giveUp({ id: index + 1, eventId: index + 1, lastError: emoji }),
    );

    const { shown, description } = service.select(giveUps);

    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(10);
    expect(shown).toEqual(giveUps.slice(0, shown.length));
    expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    expect(description.split('\n\n')).toHaveLength(shown.length);
    expect(description.endsWith(emoji)).toBe(true);
    // One more row would not have fitted.
    expect(
      service.select(giveUps.slice(0, shown.length + 1)).shown,
    ).toHaveLength(shown.length);
  });

  it('shortens the error of a first row that alone exceeds the limit', () => {
    const { shown, description } = service.select([
      giveUp({
        subscriber: 's'.repeat(3700),
        lastError: '😀'.repeat(MAX_GIVE_UP_ROW_ERROR_LENGTH),
      }),
      giveUp({ id: 8 }),
    ]);

    expect(shown.map((entry) => entry.id)).toEqual([7]);
    expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    expect(description).toMatch(/attempts: 😀{1,199}…$/v);
  });
});
