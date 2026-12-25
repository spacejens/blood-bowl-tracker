import type { MockProxy } from 'vitest-mock-extended';

import type { CoachToplistService } from '../insights/facts/coach-toplist.service';
import { sampleToplistReply } from './sample-embed-reply.test-helpers';

/**
 * Gives every `CoachToplistService` resolver a canned rendered reply, because
 * the real rendering belongs to that service's own spec.
 */
export function stubCoachToplistReplies(
  coachToplist: MockProxy<CoachToplistService>,
): void {
  coachToplist.resolveMatchesPlayed.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 9'),
  );
  coachToplist.resolveMatchesWon.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 5'),
  );
  coachToplist.resolveMatchesLost.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 3'),
  );
  coachToplist.resolveMatchesDrawn.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 1'),
  );
  coachToplist.resolveTeams.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 3'),
  );
  coachToplist.resolveCompetitionsPlayed.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 5'),
  );
  coachToplist.resolveErasActive.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 3'),
  );
  coachToplist.resolveFoulsCommitted.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 8'),
  );
  coachToplist.resolveTimesSentOff.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 6'),
  );
  coachToplist.resolveTouchdownsScored.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 42'),
  );
  coachToplist.resolveCompletions.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 30'),
  );
  coachToplist.resolveInterceptions.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 5'),
  );
  coachToplist.resolveDeflections.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 8'),
  );
  coachToplist.resolveCasualtiesCaused.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 57'),
  );
  coachToplist.resolveSeriousInjuriesCaused.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 14'),
  );
  coachToplist.resolveLastingInjuriesCaused.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 6'),
  );
  coachToplist.resolveDeathsCaused.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 4'),
  );
  coachToplist.resolveCasualtiesSuffered.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 41'),
  );
  coachToplist.resolveSeriousInjuriesSuffered.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 11'),
  );
  coachToplist.resolveLastingInjuriesSuffered.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 5'),
  );
  coachToplist.resolveDeathsSuffered.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 3'),
  );
  coachToplist.resolveTrophiesWon.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 3'),
  );
  coachToplist.resolveTimeBetweenMatchesDescending.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 45 days'),
  );
  coachToplist.resolveTimeBetweenMatchesAscending.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 12 days'),
  );
  coachToplist.resolveAverageTimeBetweenMatches.mockResolvedValue(
    sampleToplistReply('1. Roze Madder — 8 days'),
  );
}
