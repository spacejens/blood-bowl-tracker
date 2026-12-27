import { ConfigErrorMessageService } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { EraConfig } from '../eras/era-config.service';
import { EraConfigService } from '../eras/era-config.service';
import { MatchResultConfigService } from './match-result-config.service';

function era(
  resultOverrides: unknown[],
  location = 'leagues[0].eras[0]',
): EraConfig {
  return {
    location,
    leagueName: 'tLoEG',
    identity: { name: 'First era' },
    dates: { autoAssignByDate: true },
    players: { autoAssignByPlayerId: true },
    matches: { resultOverrides },
  };
}

describe('MatchResultConfigService', () => {
  let service: MatchResultConfigService;
  let eraConfig: MockProxy<EraConfigService>;

  async function build(eras: EraConfig[]): Promise<void> {
    eraConfig = mock<EraConfigService>();
    eraConfig.getEras.mockReturnValue(eras);
    const moduleRef = await Test.createTestingModule({
      providers: [
        MatchResultConfigService,
        { provide: EraConfigService, useValue: eraConfig },
        // Real, not mocked: a pure, dependency-free formatting service whose
        // exact output is what this spec's error assertions check.
        ConfigErrorMessageService,
      ],
    }).compile();
    service = moduleRef.get(MatchResultConfigService);
  }

  it('returns an empty map when no era configures overrides', async () => {
    await build([era([])]);
    expect(service.getResultOverrides().size).toBe(0);
  });

  it('treats an era without resultOverrides or a matches section as having none', async () => {
    await build([
      { ...era([]), matches: {} },
      { ...era([]), matches: undefined },
    ]);
    expect(service.getResultOverrides().size).toBe(0);
  });

  it('names the entry location in a validation error', async () => {
    await build([
      era([]),
      era(
        [
          { matchId: '1', winnerTeamCode: 'sew' },
          { matchId: '2', winnerTeamCode: '' },
        ],
        'leagues[1].eras[0]',
      ),
    ]);
    expect(() => service.getResultOverrides()).toThrow(
      /leagues\[1\]\.eras\[0\]\.matches\.resultOverrides\[1\]/v,
    );
  });

  it('maps a match id to a winning team code', async () => {
    await build([era([{ matchId: '1061', winnerTeamCode: 'sew' }])]);
    expect(service.getResultOverrides().get('1061')).toBe('sew');
  });

  it('maps the literal "draw" to null', async () => {
    await build([era([{ matchId: '1061', winnerTeamCode: 'draw' }])]);
    const overrides = service.getResultOverrides();
    expect(overrides.get('1061')).toBeNull();
    expect(overrides.has('1061')).toBe(true);
  });

  it('rejects a duplicate match id across eras', async () => {
    await build([
      era([{ matchId: '1061', winnerTeamCode: 'sew' }]),
      era([{ matchId: '1061', winnerTeamCode: 'vor' }], 'leagues[1].eras[0]'),
    ]);
    expect(() => service.getResultOverrides()).toThrow(
      'leagues: match id 1061 has a result override in more than one ' +
        'place (leagues[0].eras[0].matches.resultOverrides[0] and ' +
        'leagues[1].eras[0].matches.resultOverrides[0]).',
    );
  });

  it('rejects a non-object entry', async () => {
    await build([era(['nope'])]);
    expect(() => service.getResultOverrides()).toThrow(
      /must be an object of the form \{ matchId, winnerTeamCode \}/v,
    );
  });

  it('rejects a blank matchId', async () => {
    await build([era([{ matchId: '  ', winnerTeamCode: 'sew' }])]);
    expect(() => service.getResultOverrides()).toThrow(
      /matchId must be a non-empty string/v,
    );
  });

  it('rejects a blank winnerTeamCode', async () => {
    await build([era([{ matchId: '1061', winnerTeamCode: '' }])]);
    expect(() => service.getResultOverrides()).toThrow(
      /winnerTeamCode must be a non-empty string/v,
    );
  });
});
