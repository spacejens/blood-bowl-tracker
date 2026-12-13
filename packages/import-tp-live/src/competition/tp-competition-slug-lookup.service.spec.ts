import type { ExternalSystem } from '@blood-bowl-tracker/db';
import {
  CompetitionsService,
  ExternalSystemsService,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpCompetitionSlugLookupService } from './tp-competition-slug-lookup.service';

describe('TpCompetitionSlugLookupService', () => {
  let service: TpCompetitionSlugLookupService;
  let externalSystems: MockProxy<ExternalSystemsService>;
  let competitions: MockProxy<CompetitionsService>;

  beforeEach(async () => {
    externalSystems = mock<ExternalSystemsService>();
    competitions = mock<CompetitionsService>();
    externalSystems.upsert.mockResolvedValue({
      system: mock<ExternalSystem>({ id: 1 }),
      created: false,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpCompetitionSlugLookupService,
        { provide: ExternalSystemsService, useValue: externalSystems },
        { provide: CompetitionsService, useValue: competitions },
      ],
    }).compile();
    service = moduleRef.get(TpCompetitionSlugLookupService);
  });

  const lookup = {
    tournamentSlug: 's31',
    externalSystemName: 'TP',
  };

  it('is true when the slug resolves to a competition that has teams', async () => {
    competitions.resolve.mockResolvedValue({ found: true, id: 12 });
    competitions.hasTeams.mockResolvedValue(true);

    await expect(service.isImportedWithTeams(lookup)).resolves.toBe(true);
    expect(externalSystems.upsert).toHaveBeenCalledWith({
      name: 'TP',
      category: 'imported_data_source',
    });
    expect(competitions.resolve).toHaveBeenCalledWith({
      externalSystemId: 1,
      externalId: 's31',
    });
    expect(competitions.hasTeams).toHaveBeenCalledWith(12);
  });

  it('is false when the slug resolves to a competition without teams', async () => {
    competitions.resolve.mockResolvedValue({ found: true, id: 12 });
    competitions.hasTeams.mockResolvedValue(false);

    await expect(service.isImportedWithTeams(lookup)).resolves.toBe(false);
  });

  it('is false, without asking for teams, when no competition declares the slug', async () => {
    competitions.resolve.mockResolvedValue({ found: false });

    await expect(service.isImportedWithTeams(lookup)).resolves.toBe(false);
    expect(competitions.hasTeams).not.toHaveBeenCalled();
  });
});
