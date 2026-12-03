import { describe, expect, it } from 'vitest';

import {
  build,
  deathEvent,
  killEvent,
  orcSide,
  undeadSide,
  victimSide,
  victimTeam,
} from './player-death.test-helpers';

/** The victim's own player row, as `findPlayerSummary` resolves it. */
const victim = {
  playerName: 'Griff Oberwald',
  positionId: 60,
  positionName: 'Blitzer',
  isStarPlayer: false,
  teamId: victimSide.teamId,
};

describe('PlayerDeathService side resolution', () => {
  describe('getKillerInfo', () => {
    it("finds the victim's own side wherever it sits among the match sides", async () => {
      // The victim's side is the middle one, so excluding the first side
      // instead of the victim's own would leave the victim's team a candidate.
      const { service } = await build(
        [deathEvent({ actingMatchTeamId: null, consequenceMatchTeamId: null })],
        [orcSide, victimSide, undeadSide],
        [victim],
      );

      await expect(service.getKillerInfo(1)).resolves.toMatchObject({
        kind: 'ambiguousTeams',
        teams: [
          expect.objectContaining({ teamId: orcSide.teamId }),
          expect.objectContaining({ teamId: undeadSide.teamId }),
        ],
      });
    });
  });

  describe('getKillsInflicted', () => {
    it('matches a named victim to their own side, not just the first side', async () => {
      const { service } = await build(
        [killEvent({ consequencePlayerId: 88 })],
        [
          {
            playerName: 'Varag Ghoul-Chewer',
            positionId: 13,
            positionName: 'Blitzer',
            isStarPlayer: false,
            teamId: orcSide.teamId,
          },
        ],
        [orcSide, victimSide],
        [victim],
      );

      await expect(service.getKillsInflicted(1, 30)).resolves.toEqual([
        {
          kind: 'player',
          playerId: 88,
          playerName: 'Griff Oberwald',
          positionId: 60,
          positionName: 'Blitzer',
          isStarPlayer: false,
          ...victimTeam,
          viaFoul: false,
        },
      ]);
    });

    it('never reports a confirmed death as prevented, even when it names an avoidedBy reason', async () => {
      const { service } = await build(
        [killEvent({ consequenceAvoidedBy: 'apothecary' })],
        [
          {
            playerName: 'Varag Ghoul-Chewer',
            positionId: 13,
            positionName: 'Blitzer',
            isStarPlayer: false,
            teamId: orcSide.teamId,
          },
        ],
        [victimSide, orcSide],
      );

      await expect(service.getKillsInflicted(1, 30)).resolves.toEqual([
        { kind: 'team', ...victimTeam, viaFoul: false },
      ]);
    });
  });
});
