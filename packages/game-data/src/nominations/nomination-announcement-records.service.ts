import type { Db, SQL } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionNominations,
  competitions,
  DB,
  eq,
  gt,
  isNull,
  or,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { NominationStagesService } from './nomination-stages.service';
import type { CandidateVotes } from './nomination-vote-tally.service';
import { NominationVoteTallyService } from './nomination-vote-tally.service';

/**
 * A message about a competition's nominations that is still to be sent:
 * `opening` says that they are open, `last_call` that the grace period runs,
 * and `late_opening` both at once, for a competition whose opening was never
 * announced. `result` names the winner of a finished vote.
 */
export type DueNominationAnnouncement =
  | { kind: 'opening'; competitionId: number; competitionName: string }
  | {
      kind: 'last_call' | 'late_opening';
      competitionId: number;
      competitionName: string;
      graceEndsAt: Date;
    }
  | {
      kind: 'result';
      competitionId: number;
      competitionName: string;
      afterRevote: boolean;
      winners: string[];
      candidates: CandidateVotes[];
    };

type AnnouncementKind = DueNominationAnnouncement['kind'];

/** What a claim sets, or with null a release clears. */
interface AnnouncedColumns {
  openAnnouncedAt?: Date | null;
  graceAnnouncedAt?: Date | null;
  resultAnnouncedAt?: Date | null;
}

/**
 * Finds the nomination messages still to be sent and records which are. They
 * follow from stored state, not from which stage change just happened, so a
 * stage change missed during a restart is still announced.
 *
 * A message is claimed before it is sent and released if sending fails. The
 * claim is conditional, so concurrent callers never send one twice.
 */
@Injectable()
export class NominationAnnouncementRecordsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly stages: NominationStagesService,
    private readonly votes: NominationVoteTallyService,
  ) {}

  /**
   * The messages to send at `now`. An open competition whose deciding matches
   * are played is left out: the next stage check starts its grace period,
   * which gets one message about both.
   */
  async due(now: Date): Promise<DueNominationAnnouncement[]> {
    const rows = await this.db
      .select({
        competitionId: competitionNominations.competitionId,
        competitionName: competitions.name,
        type: competitions.type,
        playoffPlaces: competitions.playoffPlaces,
        graceEndsAt: competitionNominations.graceEndsAt,
        openAnnouncedAt: competitionNominations.openAnnouncedAt,
        stage: competitionNominations.stage,
        revoteCandidatePlayerIds:
          competitionNominations.revoteCandidatePlayerIds,
      })
      .from(competitionNominations)
      .innerJoin(
        competitions,
        eq(competitions.id, competitionNominations.competitionId),
      )
      .where(
        or(
          this.isDue('opening', now),
          this.isDue('last_call', now),
          this.isDue('result', now),
        ),
      )
      .orderBy(asc(competitionNominations.competitionId));
    const due: DueNominationAnnouncement[] = [];
    for (const row of rows) {
      const { competitionId, competitionName, type, playoffPlaces } = row;
      if (row.stage === 'awarded') {
        const afterRevote = row.revoteCandidatePlayerIds !== null;
        const candidates = await this.votes.tally(
          competitionId,
          afterRevote ? 'revote' : 'voting',
        );
        due.push({
          kind: 'result',
          competitionId,
          competitionName,
          afterRevote,
          winners: this.votes
            .leaders(candidates)
            .map((winner) => winner.playerName),
          candidates,
        });
        continue;
      }
      // A check constraint keeps the deadline null exactly while open.
      if (row.graceEndsAt !== null) {
        due.push({
          kind: row.openAnnouncedAt === null ? 'late_opening' : 'last_call',
          competitionId,
          competitionName,
          graceEndsAt: row.graceEndsAt,
        });
      } else if (
        !(await this.stages.isDecided(competitionId, { type, playoffPlaces }))
      ) {
        due.push({ kind: 'opening', competitionId, competitionName });
      }
    }
    return due;
  }

  /**
   * Records the message as sent, before it is. False when it is no longer
   * due: already claimed, or the competition has moved on.
   */
  async claim(
    { kind, competitionId }: DueNominationAnnouncement,
    now: Date,
  ): Promise<boolean> {
    const claimed = await this.db
      .update(competitionNominations)
      .set(this.columns(kind, now))
      .where(
        and(
          eq(competitionNominations.competitionId, competitionId),
          this.isDue(kind, now),
        ),
      )
      .returning({ id: competitionNominations.id });
    return claimed.length > 0;
  }

  /** Undoes a claim whose message could not be sent, so it is due again. */
  async release({
    kind,
    competitionId,
  }: DueNominationAnnouncement): Promise<void> {
    await this.db
      .update(competitionNominations)
      .set(this.columns(kind, null))
      .where(eq(competitionNominations.competitionId, competitionId));
  }

  private columns(kind: AnnouncementKind, at: Date | null): AnnouncedColumns {
    switch (kind) {
      case 'opening':
        return { openAnnouncedAt: at };
      case 'last_call':
        return { graceAnnouncedAt: at };
      case 'late_opening':
        return { openAnnouncedAt: at, graceAnnouncedAt: at };
      case 'result':
        return { resultAnnouncedAt: at };
    }
  }

  private isDue(kind: AnnouncementKind, now: Date): SQL | undefined {
    const {
      stage,
      graceEndsAt,
      openAnnouncedAt,
      graceAnnouncedAt,
      resultAnnouncedAt,
    } = competitionNominations;
    if (kind === 'result') {
      return and(eq(stage, 'awarded'), isNull(resultAnnouncedAt));
    }
    if (kind === 'opening') {
      return and(eq(stage, 'open'), isNull(openAnnouncedAt));
    }
    return and(
      eq(stage, 'grace'),
      gt(graceEndsAt, now),
      isNull(graceAnnouncedAt),
      ...(kind === 'late_opening' ? [isNull(openAnnouncedAt)] : []),
    );
  }
}
