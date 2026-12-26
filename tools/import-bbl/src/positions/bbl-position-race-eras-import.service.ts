import type {
  Era,
  RaceEraRef,
  RulesSet,
} from '@blood-bowl-tracker/api-contract';
import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  ExternalSystemBootstrapService,
  ImportResultService,
  PositionsImportService,
  ReferenceLookupService,
  ResolvedReferencesService,
} from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import { EraConfigService } from '../eras/era-config.service';

export interface SyncPositionRaceErasOptions {
  positionRaceCandidates: Map<
    number,
    { isStarPlayer: boolean; raceDbIds: Set<number> }
  >;
  racesByBblId: Map<string, { id: number; name: string }>;
  /** Every rules set the rules-sets step upserted, with its declared formats. */
  rulesSetsByName: Map<string, RulesSet>;
  /**
   * The curated eras the eras step returned, keyed by configured name, for
   * the rules sets each era spans.
   */
  erasByName: ReadonlyMap<string, Era>;
  eraIdsByRaceId: Map<number, Set<number>>;
  positionsUsedByEra: Set<string>;
}

@Injectable()
export class BblPositionRaceErasImportService {
  constructor(
    private readonly positionsImport: PositionsImportService,
    private readonly eraConfig: EraConfigService,
    private readonly importResults: ImportResultService,
    private readonly externalSystemBootstrap: ExternalSystemBootstrapService,
    private readonly lookup: ReferenceLookupService,
    private readonly resolvedReferences: ResolvedReferencesService,
  ) {}

  /**
   * Phase 2 of the positions_race_eras heuristic, deciding availability per
   * (position, race, era) after players are imported.
   *
   * A config override for a (position, race, era) wins outright. Absent one,
   * availability requires positive evidence the position was played: a star
   * player counts as available in every era regardless of use, and so does an
   * actual recorded player using the position in a matching era. Nothing else
   * counts — the characteristics projection below therefore uses exactly the
   * same rule.
   */
  async syncPositionRaceEras({
    positionRaceCandidates,
    racesByBblId,
    rulesSetsByName,
    erasByName,
    eraIdsByRaceId,
    positionsUsedByEra,
  }: SyncPositionRaceErasOptions): Promise<{
    result: ImportResult;
    rulesSetIdsByPositionId: Map<number, Set<number>>;
  }> {
    let imported = 0;
    const errors: ImportError[] = [];
    // Which rules sets each position gets a characteristics row for. Uses
    // exactly the same positive-evidence rule as the race-era availability
    // decided below (a config override, a star player, or an observed use).
    const rulesSetIdsByPositionId = new Map<number, Set<number>>();

    const bootstrap = await this.externalSystemBootstrap.bootstrap(
      [{ name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' }],
      'Failed to upsert external system: ',
    );
    if (!bootstrap.ok) {
      errors.push(bootstrap.error);
      return {
        result: this.importResults.result({ imported, errors }),
        rulesSetIdsByPositionId,
      };
    }
    const [bblSystemId] = bootstrap.ids;

    const eras = this.eraConfig.getEras();

    // One round trip for the whole run: every era referenced here was
    // upserted moments ago by the eras step, so it is already in the
    // database and resolvable by the same external id (its name) that step
    // wrote. Resolved once into a name-keyed map so the override loop below
    // can keep looking eras up by name.
    const eraNames = [...new Set(eras.map((era) => era.identity.name))];
    const eraRefs = eraNames.map((name) => ({
      externalSystemId: bblSystemId,
      externalId: name,
    }));
    const resolvedEraIds = await this.lookup.lookupMap('era', eraRefs);
    this.resolvedReferences.recordTransportFailure(resolvedEraIds, errors);
    const eraIdsByName = new Map<string, number>();
    for (const name of eraNames) {
      const id = resolvedEraIds.get(
        this.lookup.keyOf({ externalSystemId: bblSystemId, externalId: name }),
      );
      if (id !== undefined) {
        eraIdsByName.set(name, id);
      }
    }

    // Era db id -> the rules sets that era spans, as the curated era links
    // them. An era covering a rules-set change (e.g. CRP, CRP+, BB2016)
    // yields one entry per rules set; the characteristics and starting-skills
    // steps each decide which of them they write. An era the eras step did
    // not return spans no rules set here.
    const rulesSetIdsByEraId = new Map<number, Set<number>>();
    const unresolvedRulesSetsByEraId = new Map<number, Set<string>>();
    for (const era of eras) {
      const eraId = eraIdsByName.get(era.identity.name);
      if (eraId === undefined) {
        continue;
      }
      let ids = rulesSetIdsByEraId.get(eraId);
      if (!ids) {
        ids = new Set<number>();
        rulesSetIdsByEraId.set(eraId, ids);
      }
      for (const name of erasByName.get(era.identity.name)?.rulesSetNames ??
        []) {
        const rulesSet = rulesSetsByName.get(name);
        if (rulesSet === undefined) {
          let missing = unresolvedRulesSetsByEraId.get(eraId);
          if (!missing) {
            missing = new Set<string>();
            unresolvedRulesSetsByEraId.set(eraId, missing);
          }
          missing.add(name);
          continue;
        }
        ids.add(rulesSet.id);
      }
    }

    // One round trip for the whole run: every position override here
    // references a position the positions step upserted moments ago, so it
    // is already in the database and resolvable by its composite
    // typId-raceBblId external id. Resolved once into a ref-keyed map so the
    // override loop below can keep looking positions up locally.
    const overridePositionRefs = [
      ...new Set(
        eras.flatMap(
          (era) =>
            era.positions?.map((o) => `${o.positionId}-${o.raceId}`) ?? [],
        ),
      ),
    ].map((externalId) => ({ externalSystemId: bblSystemId, externalId }));
    const positionIds = await this.lookup.lookupMap(
      'position',
      overridePositionRefs,
    );
    this.resolvedReferences.recordTransportFailure(positionIds, errors);

    // Resolve config overrides to DB ids, grouped by positionId.
    // overridesByPositionId: positionId -> ("${raceId}:${eraId}" -> available)
    const overridesByPositionId = new Map<number, Map<string, boolean>>();
    for (const era of eras) {
      const eraId = eraIdsByName.get(era.identity.name);
      for (const o of era.positions ?? []) {
        const positionId = positionIds.get(
          this.lookup.keyOf({
            externalSystemId: bblSystemId,
            externalId: `${o.positionId}-${o.raceId}`,
          }),
        );
        const race = racesByBblId.get(o.raceId);
        if (
          positionId === undefined ||
          race === undefined ||
          eraId === undefined
        ) {
          const error = this.importResults.error({
            item: { ...o, era: era.identity.name },
            message: `Could not resolve positions override (typId ${o.positionId}, race ${o.raceId}, era "${era.identity.name}") to DB ids`,
          });
          // An unknown race is a configuration error whatever the lookups
          // did. Otherwise the miss is a transport failure only when every
          // lookup that came up empty failed in transport: a miss from a
          // lookup that succeeded is missing data, which a re-run would not
          // fix.
          const missedLookups = [
            ...(positionId === undefined ? [positionIds] : []),
            ...(eraId === undefined ? [resolvedEraIds] : []),
          ];
          const failedLookup =
            race !== undefined &&
            missedLookups.every((lookup) => lookup.failedTransport)
              ? missedLookups.at(0)
              : undefined;
          errors.push(
            failedLookup === undefined
              ? error
              : this.resolvedReferences.unresolvedError(failedLookup, error),
          );
          continue;
        }
        let byRaceEra = overridesByPositionId.get(positionId);
        if (!byRaceEra) {
          byRaceEra = new Map();
          overridesByPositionId.set(positionId, byRaceEra);
        }
        byRaceEra.set(`${race.id}:${eraId}`, o.available);
      }
    }

    for (const [positionId, candidate] of positionRaceCandidates) {
      const overrides = overridesByPositionId.get(positionId);
      const raceEras: RaceEraRef[] = [];
      const characteristicsEraIds = new Set<number>();
      for (const raceId of candidate.raceDbIds) {
        for (const eraId of eraIdsByRaceId.get(raceId) ?? []) {
          const key = `${raceId}:${eraId}`;
          const override = overrides?.get(key);
          // Availability and characteristics use exactly the same rule: a
          // config override wins outright, otherwise a star player is always
          // available, otherwise an actual recorded player use in a matching
          // era counts. An era's silence is not evidence of availability —
          // genuine availability with no evidence in the source data is
          // restored by hand in
          // tools/import-manual/data/batches/002-initial-cleanup/position-availability.json5.
          const include =
            override ??
            (candidate.isStarPlayer ||
              positionsUsedByEra.has(`${positionId}:${eraId}`));
          if (include) {
            raceEras.push({ raceId, eraId });
            characteristicsEraIds.add(eraId);
          }
        }
      }
      const rulesSetIds = new Set<number>();
      const missingNames = new Set<string>();
      for (const eraId of characteristicsEraIds) {
        for (const id of rulesSetIdsByEraId.get(eraId) ?? []) {
          rulesSetIds.add(id);
        }
        for (const name of unresolvedRulesSetsByEraId.get(eraId) ?? []) {
          missingNames.add(name);
        }
      }
      if (missingNames.size > 0) {
        errors.push(
          this.importResults.error({
            item: { positionId, rulesSets: [...missingNames] },
            message: `Could not resolve rules set(s) ${[...missingNames]
              .map((name) => `"${name}"`)
              .join(
                ', ',
              )} for position ${positionId}: not upserted by the rules sets step`,
          }),
        );
      }
      if (rulesSetIds.size > 0) {
        rulesSetIdsByPositionId.set(positionId, rulesSetIds);
      }

      const result = await this.positionsImport.syncRaceEras(
        { positionId, raceEras },
        errors,
      );
      if (result) {
        imported += 1;
      }
    }

    return {
      result: this.importResults.result({ imported, errors }),
      rulesSetIdsByPositionId,
    };
  }
}
