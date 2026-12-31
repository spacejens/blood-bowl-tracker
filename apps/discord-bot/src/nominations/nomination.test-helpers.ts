import type {
  NominationDetail,
  PlayerContextNames,
} from '@blood-bowl-tracker/game-data-queries';

import type { BallotNomination } from './nomination-ballot-layout.service';

/** A nomination not about any one match, with whatever a test overrides. */
export function nominationDetail(
  overrides: Partial<NominationDetail> = {},
): NominationDetail {
  return {
    id: 5,
    competitionId: 32,
    competitionName: 'Major Season 32',
    playerId: 7,
    playerName: 'Griff',
    matchId: null,
    matchName: null,
    matchPlayedAt: null,
    reason: 'Three touchdowns',
    nominatorDiscordUserId: '111',
    byBot: false,
    ...overrides,
  };
}

export const GRIFF_CONTEXT: PlayerContextNames = {
  positionName: 'Blitzer',
  teamName: 'Reikland Reavers',
  raceName: 'Human',
  eraName: 'BB2020',
  coachName: 'Roze-El',
};

/** A nomination on a ballot, linking to no match unless a test says so. */
export function ballotNomination(
  overrides: Partial<BallotNomination> = {},
): BallotNomination {
  return { ...nominationDetail(), matchUrl: undefined, ...overrides };
}
