import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { LastingInjuryFields } from './player-lasting-injuries-line.service';
import { PlayerLastingInjuriesLineService } from './player-lasting-injuries-line.service';

const HEALTHY: LastingInjuryFields = {
  missNextGame: false,
  nigglingInjuryCount: 0,
  moveReductionCount: 0,
  strengthReductionCount: 0,
  agilityReductionCount: 0,
  passingReductionCount: 0,
  armourReductionCount: 0,
};

describe('PlayerLastingInjuriesLineService', () => {
  let service: PlayerLastingInjuriesLineService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // NumberFormatterService is pure and dependency-free, so it is passed
      // real (CLAUDE.md's pure-chain carve-out).
      providers: [PlayerLastingInjuriesLineService, NumberFormatterService],
    }).compile();
    service = moduleRef.get(PlayerLastingInjuriesLineService);
  });

  it('has no line for a player with no active lasting injury', () => {
    expect(service.build(HEALTHY)).toBeUndefined();
  });

  it('lists every kind of injury in a fixed order', () => {
    expect(
      service.build({
        missNextGame: true,
        nigglingInjuryCount: 1,
        moveReductionCount: 1,
        strengthReductionCount: 2,
        agilityReductionCount: 1,
        passingReductionCount: 1,
        armourReductionCount: 1,
      }),
    ).toBe(
      'Lasting injuries: Miss next game, 1 niggling injury, MA -1, ST -2, AG -1, PA -1, AV -1',
    );
  });

  it('counts several niggling injuries in the plural', () => {
    expect(service.build({ ...HEALTHY, nigglingInjuryCount: 2 })).toBe(
      'Lasting injuries: 2 niggling injuries',
    );
  });
});
