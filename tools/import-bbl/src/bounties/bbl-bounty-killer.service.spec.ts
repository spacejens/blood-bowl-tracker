import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { BblMatchDeath } from '../match-events/bbl-match-events-import.service';
import { BblBountyKillerService } from './bbl-bounty-killer.service';

describe('BblBountyKillerService', () => {
  let service: BblBountyKillerService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BblBountyKillerService],
    }).compile();
    service = moduleRef.get(BblBountyKillerService);
  });

  const death = (overrides: Partial<BblMatchDeath> = {}): BblMatchDeath => ({
    victimPid: '27',
    causerPid: '77',
    causerTeamCode: 'fro',
    ...overrides,
  });

  const prove = (deaths: BblMatchDeath[]) =>
    service.provenKillerPid({
      deaths,
      victimPid: '27',
      collectingTeamCode: 'fro',
    });

  it("names the causer of the victim's only death when they played for the collecting team", () => {
    expect(prove([death()])).toBe('77');
  });

  it("ignores other players' deaths in the same match", () => {
    expect(prove([death({ victimPid: '5', causerPid: '6' }), death()])).toBe(
      '77',
    );
  });

  it('proves nothing when the match records no death of the victim', () => {
    expect(prove([death({ victimPid: '5' })])).toBeUndefined();
    expect(prove([])).toBeUndefined();
  });

  it('proves nothing when the match records the victim dying more than once', () => {
    expect(prove([death(), death({ causerPid: '78' })])).toBeUndefined();
  });

  it('proves nothing when the death names no causer', () => {
    expect(
      prove([death({ causerPid: undefined, causerTeamCode: undefined })]),
    ).toBeUndefined();
  });

  it('proves nothing when the causer played for another team than the collecting one', () => {
    expect(prove([death({ causerTeamCode: 'gia' })])).toBeUndefined();
  });
});
