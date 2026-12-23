import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { BountyPayerService } from './bounty-payer.service';

describe('BountyPayerService', () => {
  let service: BountyPayerService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BountyPayerService],
    }).compile();
    service = moduleRef.get(BountyPayerService);
  });

  it('names a known paying team as written', () => {
    expect(service.name('Reavers')).toBe('Reavers');
  });

  it('calls an unknown payer a mysterious stranger', () => {
    expect(service.name(null)).toBe('a mysterious stranger');
  });

  it('builds a team button for a known paying team', () => {
    expect(
      service.teamButton({ payingTeamId: 7, payingTeamName: 'Reavers' }),
    ).toEqual({
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: '7',
      label: 'Reavers',
    });
  });

  it('builds no team button when the payer is unknown', () => {
    expect(
      service.teamButton({ payingTeamId: null, payingTeamName: null }),
    ).toBeUndefined();
  });

  it('builds no team button when only the paying team name is missing', () => {
    expect(
      service.teamButton({ payingTeamId: 7, payingTeamName: null }),
    ).toBeUndefined();
  });

  it('builds no team button when only the paying team id is missing', () => {
    expect(
      service.teamButton({ payingTeamId: null, payingTeamName: 'Reavers' }),
    ).toBeUndefined();
  });
});
