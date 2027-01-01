import type {
  ImportError,
  ResolveResult,
  TpCompetitionTournament,
  UpsertCompetition,
} from '@blood-bowl-tracker/api-contract';
import type { CompetitionType } from '@blood-bowl-tracker/domain-enums';
import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsService,
  ErasService,
  ExternalSystemsService,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

import { TpCompetitionClassifierService } from './tp-competition-classifier.service';
import { TpCompetitionSpanService } from './tp-competition-span.service';

/** A stored competition's own dates, as read back by id. */
interface StoredCompetitionDates {
  startDate: string | null;
  endDate: string | null;
}

/** Options for {@link TpCompetitionUpsertService.storedDates}. */
interface StoredDatesOptions {
  competitionId: number;
  tournament: TpCompetitionTournament;
  errors: ImportError[];
}

/** Options for {@link TpCompetitionUpsertService.groupFields}. */
interface GroupFieldsOptions {
  competitionRef: ResolveResult;
  tournament: TpCompetitionTournament;
  errors: ImportError[];
}

/** What a competition's group decides about the fields it is upserted with. */
interface GroupFields {
  /**
   * A new competition's derived name and matched group; empty for a stored
   * competition, whose own are kept.
   */
  identity: Pick<UpsertCompetition, 'name' | 'competitionGroupId'>;
  /** The type the group shares, or undefined to use the date span's. */
  type: CompetitionType | undefined;
}

/** Options for {@link TpCompetitionUpsertService.upsertCompetition}. */
export interface UpsertTpCompetitionOptions {
  tournament: TpCompetitionTournament;
  /** Every dated match's date in the tournament. */
  playedDates: Date[];
  /** The era to import a new competition under, by name. */
  era: string;
  /**
   * Whether an already-imported competition is overwritten from this call's
   * data instead of left as already stored. With new `playedDates`, its era
   * is overwritten and its type and dates re-derived from `era`/`playedDates`
   * merged with its own stored dates (so its date range only ever widens).
   * With none, era, type and start date stay exactly as stored. Either way,
   * an overlay of a competition known to be unfinished resets its stored
   * `endDate` to null (see `finished`).
   * The full competition import (live standalone and `tpCompetitions.import`)
   * sees the whole competition's matches and awards and sets this, matching
   * BBL's and TP's bulk import contract (see
   * `tools/import-manual/data/batches/001-initial-seed/competitions.json5`). A
   * live match import triggering this as a side effect of importing one
   * match leaves it false: it only knows that one match's date, not the
   * competition's full span, nor whether it is finished, so it leaves a
   * stored competition's `endDate` untouched.
   */
  overlayExisting?: boolean;
  /**
   * Whether the competition is finished: at least one award has been won.
   * Left out means unknown, e.g. the awards fetch failed, which is not the
   * same as unfinished. Only a finished competition's `endDate` is written
   * from dates, as the latest of its played dates and any stored end date;
   * with no new played dates there is nothing to derive it from and it is
   * left as stored. An unfinished one (false) is created with a null
   * `endDate`, and an overlay resets a stored `endDate` to null, even with no
   * new played dates. An unknown one is created with a null `endDate` too,
   * but a stored competition's `endDate` is left exactly as stored, never
   * reset or written. The start date and type still derive from match dates
   * in every case.
   */
  finished?: boolean;
  errors: ImportError[];
}

/** What the later stages of a competition import need of an upserted competition. */
export interface UpsertedTpCompetition {
  tpSystemId: number;
  competitionId: number;
  /** TP's id of the competition: its external id under the TP system. */
  competitionTpId: number;
  /** The era the competition is stored under. */
  eraId: number;
  /** The competition's curated group. */
  competitionGroupId: number;
  /**
   * Whether this upsert created the competition, rather than updating one
   * already imported. Read only by the live imports, to decide whether to
   * backfill a brand-new competition's matches and teams.
   */
  created: boolean;
}

@Injectable()
export class TpCompetitionUpsertService {
  constructor(
    private readonly externalSystems: ExternalSystemsService,
    private readonly eras: ErasService,
    private readonly competitions: CompetitionsService,
    private readonly span: TpCompetitionSpanService,
    private readonly classifier: TpCompetitionClassifierService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Upserts a TP tournament as a competition, keyed by its TP id, and records
   * its slug as a second TP external id.
   *
   * A brand-new competition is classified by matching its raw TP name
   * against the curated competition groups' name patterns: exactly one match
   * gives it that group, a standard name continuing the group's numbering,
   * and the type every competition already in the group shares (falling back
   * to the date-span heuristic when they disagree or there are none). No
   * match, or more than one, fails it with an error saying which. Its era is
   * resolved by name and its start date derived from its matches' dates. Its
   * end date is derived too only when `finished`, and null otherwise.
   *
   * An already-imported competition keeps its stored name -- the curated or
   * derived standard name, never overwritten by TP's raw one -- has its
   * external id link ensured, and is never reclassified. When
   * `overlayExisting` is set and this call has new match dates, its era is
   * overwritten and its type and dates are re-derived from those dates
   * merged with its stored dates (so the range only ever widens), the type
   * again preferring the one its group shares; the end date is written only
   * when `finished`, reset to null when known unfinished, and left as stored
   * when unknown. When `overlayExisting` is set with no new match dates, era,
   * type and start date are left as stored, and the end date is reset to null
   * when known unfinished, otherwise left as stored. Without
   * `overlayExisting`, a stored competition with a start date keeps every
   * field but its playoff places.
   *
   * The tournament's number of playoff places is stored whenever TP gives
   * one, whatever else is kept; when it gives none, a stored number is kept.
   *
   * A stored competition is read back once whenever it exists and the call
   * has dated matches, so a null start date can be filled in.
   * One whose start date is still null has its era, type and dates derived
   * from them even without `overlayExisting`, so its start date is set from
   * its first match. A new competition with no dated match is created with
   * no start or end date and the type its group shares, or skipped with an
   * error when the group shares none. Resolves the stored competition once
   * upserted; each failure records one error and resolves undefined.
   */
  async upsertCompetition({
    tournament,
    playedDates,
    era,
    overlayExisting = false,
    finished,
    errors,
  }: UpsertTpCompetitionOptions): Promise<UpsertedTpCompetition | undefined> {
    const tpSystem = await this.recorder.record({
      run: () => this.externalSystems.upsert(TP_EXTERNAL_SYSTEM),
      item: { externalSystems: [TP_EXTERNAL_SYSTEM.name] },
      errors,
      buildErrorMessage: (error) => this.recorder.messageOf(error),
    });
    if (tpSystem === undefined) {
      return undefined;
    }
    const tpSystemId = tpSystem.system.id;
    // The numeric id identifies the competition; the slug is a second id in
    // the same system, so a feed notification linking only the competition's
    // page can look it up. TP slugs are not purely numeric, so a slug cannot
    // equal a numeric tournament id.
    const externalIds = [
      { externalSystemId: tpSystemId, externalId: String(tournament.id) },
      { externalSystemId: tpSystemId, externalId: tournament.slug },
    ];
    const competitionRef = await this.competitions.resolve({
      externalSystemId: tpSystemId,
      externalId: String(tournament.id),
    });

    let stored: StoredCompetitionDates | undefined;
    if (competitionRef.found && playedDates.length > 0) {
      stored = await this.storedDates({
        competitionId: competitionRef.id,
        tournament,
        errors,
      });
      if (stored === undefined) {
        return undefined;
      }
    }

    let fields: Pick<
      UpsertCompetition,
      'name' | 'competitionGroupId' | 'type' | 'eraId' | 'startDate' | 'endDate'
    > = {};
    const derivesFields =
      !competitionRef.found ||
      (stored !== undefined && (overlayExisting || stored.startDate === null));
    if (derivesFields) {
      const eraRef = await this.eras.resolve({
        externalSystemId: tpSystemId,
        externalId: era,
      });
      if (!eraRef.found) {
        errors.push(
          this.importResults.error({
            item: { competition: tournament.id, era },
            message: `Skipping competition "${tournament.name}": era "${era}" does not exist.`,
          }),
        );
        return undefined;
      }
      // A stored start or end date still null is absent, never the epoch.
      const storedDates = [stored?.startDate, stored?.endDate].flatMap(
        (date) => (date === null || date === undefined ? [] : [new Date(date)]),
      );
      const span = this.span.derive([...playedDates, ...storedDates]);
      const group = await this.groupFields({
        competitionRef,
        tournament,
        errors,
      });
      if (group === undefined) {
        return undefined;
      }
      if (span === undefined) {
        // Only a new competition reaches here: a stored one derives only
        // with played dates. It is created with no dates, typed by its group.
        if (group.type === undefined) {
          errors.push(
            this.importResults.error({
              item: { competition: tournament.id },
              message: `Skipping competition "${tournament.name}": cannot determine type without dated matches (its competition group shares no type).`,
            }),
          );
          return undefined;
        }
        fields = { ...group.identity, type: group.type, eraId: eraRef.id };
      } else {
        fields = {
          ...group.identity,
          type: group.type ?? span.type,
          eraId: eraRef.id,
          startDate: span.startDate,
          ...this.endDateField({
            finished,
            isNew: !competitionRef.found,
            overlaid: overlayExisting,
            endDate: span.endDate,
          }),
        };
      }
    } else if (overlayExisting && finished === false) {
      // Nothing to derive from, so an overlay of a known-unfinished
      // competition writes only the end date reset. A finished overlay with no
      // dated matches has no end date to derive and leaves it as stored (so a
      // finished competition whose matches are all undated keeps whatever end
      // date it had, possibly none); an unknown one never touches it.
      fields = { endDate: null };
    }
    const upserted = await this.recorder.record({
      run: () =>
        this.competitions.upsert({
          ...fields,
          playoffPlaces: tournament.playoffPlaces,
          teamEraIds: [],
          externalIds,
        }),
      item: { competition: tournament.id },
      errors,
      buildErrorMessage: (error) =>
        `Failed to upsert competition "${tournament.name}" (TP id ${tournament.id}): ${this.recorder.messageOf(error)}`,
    });
    if (upserted === undefined) {
      return undefined;
    }
    return {
      tpSystemId,
      competitionId: upserted.competition.id,
      competitionTpId: tournament.id,
      eraId: upserted.competition.eraId,
      competitionGroupId: upserted.competition.competitionGroupId,
      created: upserted.created,
    };
  }

  /**
   * The end date to write alongside derived fields: the derived one for a
   * finished competition, null for a new one that is not finished, null for a
   * stored one known unfinished and overlaid, and nothing (leaving the
   * stored value) for any other stored one, including one whose finished
   * state is unknown.
   */
  private endDateField({
    finished,
    isNew,
    overlaid,
    endDate,
  }: {
    finished: boolean | undefined;
    isNew: boolean;
    overlaid: boolean;
    endDate: string;
  }): Pick<UpsertCompetition, 'endDate'> {
    if (finished === true) {
      return { endDate };
    }
    const resets = isNew || (overlaid && finished === false);
    return resets ? { endDate: null } : {};
  }

  /**
   * What the competition's group decides. A stored competition keeps its
   * name and group, and only contributes the type its group shares. A new
   * one is classified by its raw name; when that is not confident -- no
   * group's pattern matches, or several do -- one error says which and this
   * resolves undefined, so the competition is skipped rather than left to
   * fail the database's NOT NULL group constraint. A classifier failure also
   * records one error and is treated as a skip.
   */
  private async groupFields({
    competitionRef,
    tournament,
    errors,
  }: GroupFieldsOptions): Promise<GroupFields | undefined> {
    const buildSkipMessage = (error: unknown): string =>
      `Skipping competition "${tournament.name}": ${this.recorder.messageOf(error)}`;

    if (competitionRef.found) {
      const result = await this.recorder.record({
        run: async () => ({
          type: await this.classifier.sharedTypeOfCompetitionGroup(
            competitionRef.id,
          ),
        }),
        item: { competition: tournament.id },
        errors,
        buildErrorMessage: buildSkipMessage,
      });
      if (result === undefined) {
        return undefined;
      }
      return { identity: {}, type: result.type };
    }
    const classification = await this.recorder.record({
      run: () => this.classifier.classifyNew(tournament.name),
      item: { competition: tournament.id },
      errors,
      buildErrorMessage: buildSkipMessage,
    });
    if (classification === undefined) {
      return undefined;
    }
    if (classification.kind === 'classified') {
      return {
        identity: {
          name: classification.name,
          competitionGroupId: classification.competitionGroupId,
        },
        type: classification.type,
      };
    }
    const reason =
      classification.kind === 'unmatched'
        ? 'no competition group could be confidently matched.'
        : `matched multiple competition groups (${classification.groupNames.join(', ')}).`;
    errors.push(
      this.importResults.error({
        item: { competition: tournament.id },
        message: `Skipping competition "${tournament.name}": ${reason}`,
      }),
    );
    return undefined;
  }

  /**
   * A stored competition's own dates, read back by id. Undefined when the
   * competition was just resolved as existing but its row cannot be read
   * back, or that read fails outright: either way the caller skips the
   * competition rather than deriving from the played dates alone (which
   * could shrink the stored range or reclassify its type) or letting the
   * read's rejection abort the rest of the import. Records one error either
   * way, so this is the only place that reports a read failure.
   */
  private async storedDates({
    competitionId,
    tournament,
    errors,
  }: StoredDatesOptions): Promise<StoredCompetitionDates | undefined> {
    return this.recorder.record({
      run: async () => {
        const row = await this.competitions.findById(competitionId);
        if (row === undefined) {
          throw new Error(
            'stored competition could not be read back after being resolved.',
          );
        }
        return { startDate: row.startDate, endDate: row.endDate };
      },
      item: { competition: tournament.id },
      errors,
      buildErrorMessage: (error) =>
        `Skipping competition "${tournament.name}": ${this.recorder.messageOf(error)}`,
    });
  }
}
