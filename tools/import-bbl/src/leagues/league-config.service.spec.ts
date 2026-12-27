import { ConfigErrorMessageService } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { ImportBblConfigService } from '../config/import-bbl-config.service';
import { LeagueConfigService } from './league-config.service';

async function makeService(leagues: unknown): Promise<LeagueConfigService> {
  const config = mock<ImportBblConfigService>();
  config.get.mockImplementation((key: string) =>
    key === 'leagues' ? leagues : undefined,
  );
  const moduleRef = await Test.createTestingModule({
    providers: [
      LeagueConfigService,
      { provide: ImportBblConfigService, useValue: config },
      // Real, not mocked: a pure, dependency-free formatting service whose
      // exact output is what this spec's error assertions check.
      ConfigErrorMessageService,
    ],
  }).compile();
  return moduleRef.get(LeagueConfigService);
}

describe('LeagueConfigService', () => {
  it('returns every configured league name in order', async () => {
    const leagues = [
      { name: 'tLoEG', eras: [] },
      { name: 'GBBL', eras: [] },
    ];
    const service = await makeService(leagues);
    expect(service.getLeagueNames()).toEqual(['tLoEG', 'GBBL']);
  });

  it('throws when leagues is not set', async () => {
    const service = await makeService(undefined);
    expect(() => service.getLeagueNames()).toThrow(
      'leagues is not set in import-bbl-config.json5. Set it to a ' +
        'non-empty array of leagues, each with a name (e.g. "tLoEG").',
    );
  });

  it('throws when leagues is empty', async () => {
    const service = await makeService([]);
    expect(() => service.getLeagueNames()).toThrow(
      'leagues in import-bbl-config.json5 must be a non-empty array of leagues.',
    );
  });

  it('throws the top-level message when leagues is not an array', async () => {
    const service = await makeService('tLoEG');
    expect(() => service.getLeagueNames()).toThrow(
      'leagues in import-bbl-config.json5 must be a non-empty array of leagues.',
    );
  });

  it('throws when a league has an empty name', async () => {
    const leagues = [{ name: '', eras: [] }];
    const service = await makeService(leagues);
    expect(() => service.getLeagueNames()).toThrow('leagues[0].name');
  });

  it('throws when two leagues share a name', async () => {
    const leagues = [
      { name: 'tLoEG', eras: [] },
      { name: 'tLoEG', eras: [] },
    ];
    const service = await makeService(leagues);
    expect(() => service.getLeagueNames()).toThrow(/tLoEG/v);
  });
});
