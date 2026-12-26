import type {
  ImportError,
  TeamEra,
  UpsertCoach,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import {
  UpsertCoachSchema,
  UpsertTeamSchema,
} from '@blood-bowl-tracker/api-contract';
import {
  CoachesService,
  RacesService,
  TeamsService,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  NameExternalIdService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpRoster } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import type { TpRosterContext } from '../tp-roster-context.service';

/** Options for {@link TpTeamUpsertService.upsertTeam}. */
export interface UpsertTeamOptions {
  roster: TpRoster;
  context: TpRosterContext;
  errors: ImportError[];
  /**
   * The team's old numeric id from the caller's run-wide alias map, used
   * instead of the one the roster's image file names; see {@link upsertTeam}.
   */
  legacyTpId: string | undefined;
  /**
   * Other TP ids the caller knows this same team by, each added as a TP
   * external id whatever the shape of the roster's own id.
   */
  aliasTpIds: string[] | undefined;
  /**
   * The subset of the team's TP ids that belong to the context's era; only
   * these (with the roster's own ids) become the team era's external ids.
   */
  eraAliasTpIds: string[] | undefined;
}

@Injectable()
export class TpTeamUpsertService {
  constructor(
    private readonly races: RacesService,
    private readonly coaches: CoachesService,
    private readonly teams: TeamsService,
    private readonly nameExternalId: NameExternalIdService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
    private readonly ids: TpIdShapeService,
  ) {}

  /**
   * Upserts the roster's team under the context's era. A team is keyed by
   * its roster id (TP external id) and its name (Name external id); its race
   * resolves by TP race code. Its coach is upserted from the roster's own
   * coach id and name — created under the roster's name when unknown; a
   * known coach, like a known team, keeps its stored name — so a coach
   * never imported before does not block the team. A blank
   * (trimmed-empty) coach name omits both the `name` field and the Name
   * external id from the upsert, so an already-known coach still resolves
   * by TP id alone without its stored name or Name-system identity being
   * corrupted to an empty string. A team whose
   * race cannot be resolved, or whose coach upsert fails, is recorded as an
   * error and skipped rather than upserted with an invalid foreign key. The
   * race resolve and coach upsert run in parallel, so a coach can still be
   * created or refreshed even when the race then turns out unresolvable and
   * the team is skipped — intentional: the coach is a valid entity in its
   * own right, and a later import of the same roster converges once the
   * race is resolvable.
   * A team TP has since given a UUID is also keyed by its old numeric id
   * (`legacyTpId` when given, else the one its image file names), so an
   * already-imported team is found and gains the UUID rather than being
   * duplicated. A team whose own id is numeric is
   * keyed by that id alone, even when its image file names another number.
   * Every `aliasTpIds` entry not already among those ids is added too.
   * The team era's external ids for the context's era are the roster's own
   * TP ids plus `eraAliasTpIds`: an alias id may belong to another era's
   * roster, which must not identify this era.
   * Returns every team era the team now has — the era sync only ever adds,
   * so an era an earlier import linked stays linked — or undefined when
   * nothing was upserted.
   */
  async upsertTeam({
    roster,
    context,
    errors,
    legacyTpId,
    aliasTpIds = [],
    eraAliasTpIds = [],
  }: UpsertTeamOptions): Promise<TeamEra[] | undefined> {
    const coachData: UpsertCoach = {
      ...(roster.coachName === '' ? {} : { name: roster.coachName }),
      externalIds: [
        {
          externalSystemId: context.tpSystemId,
          externalId: roster.coachTpId,
        },
        ...(roster.coachName === ''
          ? []
          : [
              {
                externalSystemId: context.nameSystemId,
                externalId: this.nameExternalId.forCoach(roster.coachName),
              },
            ]),
      ],
    };
    const [race, coachUpsert] = await Promise.all([
      this.races.resolve({
        externalSystemId: context.tpSystemId,
        externalId: roster.teamRaceCode,
      }),
      // Parsed through the contract schema, like the team below, so a
      // direct call is held to the same validation an RPC call would be.
      this.recorder.record({
        run: () => this.coaches.upsert(UpsertCoachSchema.parse(coachData)),
        item: {
          team: roster.id,
          coachTpId: roster.coachTpId,
          coachName: roster.coachName,
        },
        errors,
        buildErrorMessage: (error) =>
          `Failed to import team "${roster.teamName}": could not import coach "${roster.coachName}": ${this.recorder.messageOf(error)}`,
      }),
    ]);
    if (!race.found) {
      errors.push(
        this.importResults.error({
          item: { team: roster.id, teamRaceCode: roster.teamRaceCode },
          message: `Failed to import team "${roster.teamName}": could not resolve race for code "${roster.teamRaceCode}"`,
        }),
      );
      return undefined;
    }
    if (coachUpsert === undefined) {
      // The recorder already recorded the coach failure.
      return undefined;
    }

    const legacyId = legacyTpId ?? roster.legacyId;
    const ownTpIds = [
      roster.id,
      ...(legacyId === undefined || this.ids.isLegacyNumeric(roster.id)
        ? []
        : [legacyId]),
    ];
    const tpIds = [...new Set([...ownTpIds, ...aliasTpIds])];
    const toTpExternalIds = (ids: string[]) =>
      ids.map((externalId) => ({
        externalSystemId: context.tpSystemId,
        externalId,
      }));
    const tpExternalIds = toTpExternalIds(tpIds);
    const data: UpsertTeam = {
      name: roster.teamName,
      raceId: race.id,
      coachId: coachUpsert.coach.id,
      eras: [context.era.id],
      // A TP roster belongs to one era, so its own ids also name this era's
      // team era, which the Discord bot links to on TP. Team-level aliases
      // may belong to other eras' rosters, so only the era's own are added.
      eraExternalIds: toTpExternalIds([
        ...new Set([...ownTpIds, ...eraAliasTpIds]),
      ]),
      externalIds: [
        ...tpExternalIds,
        {
          externalSystemId: context.nameSystemId,
          externalId: this.nameExternalId.forTeam(roster.teamName),
        },
      ],
    };
    // Parsed through the contract schema so a direct call is held to the
    // same validation a teams.upsert RPC call would be.
    const upserted = await this.recorder.record({
      run: () => this.teams.upsert(UpsertTeamSchema.parse(data)),
      item: data,
      errors,
      buildErrorMessage: (error) =>
        `Failed to import team "${roster.teamName}": ${this.recorder.messageOf(error)}`,
    });
    return upserted?.team.eras;
  }
}
