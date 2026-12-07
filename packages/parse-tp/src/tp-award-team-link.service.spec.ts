import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpAwardTeamLinkService } from './tp-award-team-link.service';

const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';

describe('TpAwardTeamLinkService', () => {
  let link: TpAwardTeamLinkService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpAwardTeamLinkService],
    }).compile();
    link = moduleRef.get(TpAwardTeamLinkService);
  });

  it("names the award's team by its inscription, keeping the old id as fallback", () => {
    expect(
      link.link({
        awards: [
          {
            id: 26540,
            awardType: 1,
            rosterId: '220540',
            inscriptionId: 240132,
          },
        ],
        inscriptionTeams: [{ inscriptionId: 240132, rosterId: UUID }],
      }),
    ).toEqual([
      { id: 26540, awardType: 1, rosterId: UUID, fallbackRosterId: '220540' },
    ]);
  });

  it('keeps an award whose inscription is not listed, dropping the inscription id', () => {
    expect(
      link.link({
        awards: [
          { id: 1, awardType: 1, rosterId: '220540', inscriptionId: 999 },
        ],
        inscriptionTeams: [],
      }),
    ).toEqual([{ id: 1, awardType: 1, rosterId: '220540' }]);
  });

  it('links an award through any inscription of its team, ignoring a registration with no inscription id', () => {
    expect(
      link.link({
        awards: [
          { id: 1, awardType: 1, rosterId: '220540', inscriptionId: 241000 },
        ],
        inscriptionTeams: [
          { rosterId: 'other' },
          { inscriptionId: 240132, rosterId: UUID },
          { inscriptionId: 241000, rosterId: UUID },
        ],
      }),
    ).toEqual([
      { id: 1, awardType: 1, rosterId: UUID, fallbackRosterId: '220540' },
    ]);
  });

  it('keeps an old-format award, which has no inscription id', () => {
    const award = {
      id: 2,
      awardType: 200,
      name: 'Wooden Spoon',
      rosterId: '167599',
    };
    expect(
      link.link({
        awards: [award],
        inscriptionTeams: [{ inscriptionId: 5, rosterId: '1' }],
      }),
    ).toEqual([award]);
  });

  it('keeps an existing fallback id over the replaced roster id', () => {
    expect(
      link.link({
        awards: [
          {
            id: 3,
            awardType: 1,
            rosterId: '220540',
            fallbackRosterId: '111',
            inscriptionId: 7,
          },
        ],
        inscriptionTeams: [{ inscriptionId: 7, rosterId: UUID }],
      }),
    ).toEqual([
      { id: 3, awardType: 1, rosterId: UUID, fallbackRosterId: '111' },
    ]);
  });

  it('leaves the award alone when the inscription names the same team', () => {
    expect(
      link.link({
        awards: [{ id: 4, awardType: 1, rosterId: '42', inscriptionId: 8 }],
        inscriptionTeams: [{ inscriptionId: 8, rosterId: '42' }],
      }),
    ).toEqual([{ id: 4, awardType: 1, rosterId: '42' }]);
  });
});
