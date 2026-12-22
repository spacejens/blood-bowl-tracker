import { describe, expect, it } from 'vitest';

import {
  ImportTpMatchSchema,
  TpBracketMatchSchema,
  TpMatchImportResultSchema,
} from './tp-match';

const bracketMatch = {
  id: '662796',
  phaseOrder: 3,
  round: 1,
  homeTeamTpId: '163386',
  awayTeamTpId: '179769',
  winner: 'away',
};

describe('TpBracketMatchSchema', () => {
  it('accepts UUID ids and rejects a numeric team id', () => {
    const uuid = {
      ...bracketMatch,
      id: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
      homeTeamTpId: '0b1c2d3e-e867-4968-b3aa-ced1ff984414',
    };
    expect(TpBracketMatchSchema.safeParse(uuid).success).toBe(true);
    expect(
      TpBracketMatchSchema.safeParse({ ...bracketMatch, homeTeamTpId: 163386 })
        .success,
    ).toBe(false);
  });

  it('accepts a bracket match, with or without a winner', () => {
    expect(TpBracketMatchSchema.safeParse(bracketMatch).success).toBe(true);
    const undecided = {
      id: bracketMatch.id,
      phaseOrder: bracketMatch.phaseOrder,
      round: bracketMatch.round,
      homeTeamTpId: bracketMatch.homeTeamTpId,
      awayTeamTpId: bracketMatch.awayTeamTpId,
    };
    expect(TpBracketMatchSchema.safeParse(undecided).success).toBe(true);
  });

  it('drops fields the classifier never reads', () => {
    expect(
      TpBracketMatchSchema.parse({ ...bracketMatch, matchEvents: [1, 2] }),
    ).toEqual(bracketMatch);
  });

  it('accepts each winner value, including a draw', () => {
    for (const winner of ['home', 'away', 'draw']) {
      expect(
        TpBracketMatchSchema.parse({ ...bracketMatch, winner }).winner,
      ).toBe(winner);
    }
  });

  it('rejects an unknown winner', () => {
    expect(
      TpBracketMatchSchema.safeParse({ ...bracketMatch, winner: 'Local' })
        .success,
    ).toBe(false);
  });
});

describe('ImportTpMatchSchema', () => {
  it('accepts raw match JSON, its bracket and competition TP id', () => {
    const parsed = ImportTpMatchSchema.parse({
      match: { matchId: 662796, anything: ['raw'] },
      bracket: [bracketMatch],
      competitionTpId: 18442,
    });
    expect(parsed.match).toEqual({ matchId: 662796, anything: ['raw'] });
    expect(parsed.bracket).toEqual([bracketMatch]);
  });

  it("accepts the competition's playoff places, and does without them", () => {
    const input = { match: {}, bracket: [], competitionTpId: 1 };
    expect(
      ImportTpMatchSchema.parse({ ...input, playoffPlaces: 6 }).playoffPlaces,
    ).toBe(6);
    expect(ImportTpMatchSchema.parse(input).playoffPlaces).toBeUndefined();
    expect(
      ImportTpMatchSchema.safeParse({ ...input, playoffPlaces: 'six' }).success,
    ).toBe(false);
  });

  it('accepts and drops an externalSystemName an older client still sends', () => {
    const parsed = ImportTpMatchSchema.parse({
      match: {},
      bracket: [],
      competitionTpId: 1,
      externalSystemName: 'tourplay.net',
    });

    expect(parsed).not.toHaveProperty('externalSystemName');
  });

  it('rejects a missing competition', () => {
    expect(
      ImportTpMatchSchema.safeParse({
        match: {},
        bracket: [],
      }).success,
    ).toBe(false);
  });
});

describe('TpMatchImportResultSchema', () => {
  const ok = { success: true, imported: 1, errors: [] };
  const full = {
    match: ok,
    participation: ok,
    starPlayerHires: ok,
    events: { ...ok, imported: 14 },
    outcome: ok,
    hiredStarPlayers: [{ playerId: 900, created: true }],
  };

  it('keeps the marker of an unplayed match that was not recorded, and accepts only true', () => {
    expect(
      TpMatchImportResultSchema.parse({
        ...full,
        plannedMatchNotRecorded: true,
      }).plannedMatchNotRecorded,
    ).toBe(true);
    expect(TpMatchImportResultSchema.parse(full)).not.toHaveProperty(
      'plannedMatchNotRecorded',
    );
    expect(
      TpMatchImportResultSchema.safeParse({
        ...full,
        plannedMatchNotRecorded: false,
      }).success,
    ).toBe(false);
  });

  it('accepts one ImportResult per stage plus the hired star players', () => {
    expect(TpMatchImportResultSchema.safeParse(full).success).toBe(true);
  });

  it('keeps each hired star player with its id and created flag', () => {
    expect(TpMatchImportResultSchema.parse(full).hiredStarPlayers).toEqual([
      { playerId: 900, created: true },
    ]);
    for (const hired of [{ created: true }, { playerId: 900 }]) {
      expect(
        TpMatchImportResultSchema.safeParse({
          ...full,
          hiredStarPlayers: [hired],
        }).success,
      ).toBe(false);
    }
  });

  it('requires the star player hires stage and the hired star players', () => {
    const { starPlayerHires: _s, ...noStage } = full;
    const { hiredStarPlayers: _h, ...noPlayers } = full;
    expect(TpMatchImportResultSchema.safeParse(noStage).success).toBe(false);
    expect(TpMatchImportResultSchema.safeParse(noPlayers).success).toBe(false);
  });
});
