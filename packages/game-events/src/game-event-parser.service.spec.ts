import type { GameEventRow } from '@blood-bowl-tracker/db';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { GameEventParserService } from './game-event-parser.service';

function row(overrides: Partial<GameEventRow>): GameEventRow {
  return {
    id: 7,
    type: 'era_ended',
    origin: 'clock',
    occurredAt: new Date('2026-12-11T06:00:00Z'),
    schemaVersion: 1,
    payload: { eraId: 5 },
    poisonReportedAt: null,
    createdAt: new Date('2026-12-11T06:00:00Z'),
    updatedAt: new Date('2026-12-11T06:00:00Z'),
    historyVersion: 1,
    historyPeriod: '[2026-12-11 06:00:00+00,)',
    ...overrides,
  };
}

describe('GameEventParserService', () => {
  let service: GameEventParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [GameEventParserService],
    }).compile();
    service = moduleRef.get(GameEventParserService);
  });

  it('parses a valid v1 era_ended row', () => {
    expect(service.parse(row({}))).toEqual({
      ok: true,
      event: {
        id: 7,
        origin: 'clock',
        occurredAt: new Date('2026-12-11T06:00:00Z'),
        type: 'era_ended',
        payload: { eraId: 5 },
      },
    });
  });

  it('reports a payload that fails the schema', () => {
    const result = service.parse(row({ payload: { eraId: 'x' } }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/eraId/);
    }
  });

  it('reports an unknown schema version', () => {
    expect(service.parse(row({ schemaVersion: 2 }))).toEqual({
      ok: false,
      reason: 'Unknown schema version 2',
    });
  });
});
