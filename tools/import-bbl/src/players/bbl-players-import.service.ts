import type {
  Era,
  RulesSet,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  ExternalSystemBootstrapService,
  ImportResultService,
  JourneymanRuleService,
  PlayersImportService,
  ReferenceLookupService,
  ResolvedReferencesService,
  TeamsImportService,
} from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import { EraConfigService } from '../eras/era-config.service';
import { CharacteristicNotationConversionService } from '../shared/characteristic-notation-conversion.service';
import { UpsertFieldNarrowingService } from '../shared/upsert-field-narrowing.service';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import { BblJourneymanAdvancementsService } from './bbl-journeyman-advancements.service';
import type { BblScrapedSpp } from './bbl-spp-adjustments-import.service';
import type { BblPlayerAdvancements } from './player-page-parser';
import { PlayerPageParser } from './player-page-parser';

const PLAYER_PAGE_TYPE = 'pl';

interface ImportPlayersOptions {
  teamsByCode: Map<string, UpsertTeam>;
  racesByBblId: Map<string, { id: number; name: string }>;
  /**
   * Every upserted rules set, keyed by name — for its declared
   * `passingFormat`, which decides whether a player's scraped Passing value
   * applies to their era at all.
   */
  rulesSetsByName: Map<string, RulesSet>;
  /**
   * The curated eras the eras step returned, keyed by configured name, for
   * each era's rules-set names in link order.
   */
  erasByName: ReadonlyMap<string, Era>;
}

@Injectable()
export class BblPlayersImportService {
  constructor(
    private readonly sourceReader: BblSourceReader,
    private readonly playerPageParser: PlayerPageParser,
    private readonly playersImport: PlayersImportService,
    private readonly teamsImport: TeamsImportService,
    private readonly eraConfig: EraConfigService,
    private readonly externalSystemBootstrap: ExternalSystemBootstrapService,
    private readonly importResults: ImportResultService,
    private readonly pageParseError: PageParseErrorService,
    private readonly upsertFieldNarrowing: UpsertFieldNarrowingService,
    private readonly notationConversion: CharacteristicNotationConversionService,
    private readonly lookup: ReferenceLookupService,
    private readonly journeymanRule: JourneymanRuleService,
    private readonly journeymanAdvancements: BblJourneymanAdvancementsService,
    private readonly resolvedReferences: ResolvedReferencesService,
  ) {}

  /**
   * Import every player found on the BBL `p=pl` pages. Each player is resolved
   * to a team era (via its team code + the era whose player-id range contains
   * its pid, or an explicit `playerIdOverrides` entry when the pid is a known
   * boundary exception) and a position (via the composite typId-raceBblId
   * key), then upserted keyed by its pid under the BBL external system only —
   * unlike other entities, players get no Name external id, since player
   * names are not guaranteed unique across the league. Players that cannot be
   * fully resolved are recorded as errors and skipped. Idempotent. Each
   * player's scraped MA/ST/AG/PA/AV line is sent alongside, validated
   * server-side against the last rules set the curated era links — a rules set
   * that declares no Passing characteristic receives a null Passing rather
   * than the value BBL's BB2020 migration wrote onto most players, and a
   * rules set that writes Agility/Armour as bare numbers receives those two
   * converted out of BBL's BB2020 notation. Each player's status
   * (active/dead/retired/temporarily retired, from their page header) is sent
   * too, along with the player's journeyman marker; a journeyman's gained
   * Loner is left out of his advancements (the server keeps it as a starting
   * skill).
   */
  async importPlayers({
    teamsByCode,
    racesByBblId,
    rulesSetsByName,
    erasByName,
  }: ImportPlayersOptions): Promise<{
    result: ImportResult;
    playerIdsByPid: Map<string, number>;
    /**
     * The team era each imported player belongs to, keyed by pid. A player
     * never changes teams, so this is also the team era a trophy award for
     * that player is recorded under (see
     * `packages/db/src/schema/game-data/trophy-awards.ts`).
     */
    teamEraIdsByPid: Map<string, number>;
    /**
     * The era each imported player was imported under, keyed by pid: the
     * era of their team era. The bounties step reads it for the era a
     * bounty on that player is paid in.
     */
    eraIdsByPid: Map<string, number>;
    positionsUsedByEra: Set<string>;
    scrapedSppByPlayerId: Map<number, BblScrapedSpp>;
    insertedPlayerIds: number[];
    /**
     * Every upserted player's skills and characteristic increases, keyed by
     * their DATABASE id (not pid) so the sync step needs no second
     * resolution. A player with neither is included, so the sync states their
     * increases as none. Accumulated across the whole page scan and written by
     * one BblPlayerSkillsImportService call after this step, mirroring how
     * position starting skills accumulate before their single
     * StartingSkillsImportService call.
     */
    advancementsByPlayerId: Map<number, BblPlayerAdvancements>;
  }> {
    let imported = 0;
    const errors: ImportError[] = [];
    const playerIdsByPid = new Map<string, number>();
    const teamEraIdsByPid = new Map<string, number>();
    const eraIdsByPid = new Map<string, number>();
    const positionsUsedByEra = new Set<string>();
    // BBL's own displayed career total and unspent figure per imported
    // player, keyed by DB id. Inputs to the server's SPP adjustment sync;
    // neither is stored as shown.
    const scrapedSppByPlayerId = new Map<number, BblScrapedSpp>();
    // The DB ids of players this run INSERTED, as opposed to updated. Only
    // these need the post-matchEvents lasting-injury history backfill: an
    // existing player already has whatever history their earlier runs built,
    // and re-manufacturing it would add a spurious version pair every run.
    const insertedPlayerIds: number[] = [];
    // Every upserted player's skills and characteristic increases, keyed by
    // their DATABASE id (not pid) so the sync step needs no second
    // resolution. Accumulated across the whole page scan and written by one
    // BblPlayerSkillsImportService call after this step, mirroring how
    // position starting skills accumulate before their single
    // StartingSkillsImportService call.
    const advancementsByPlayerId = new Map<number, BblPlayerAdvancements>();

    const bootstrap = await this.externalSystemBootstrap.bootstrap(
      [{ name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' }],
      'Failed to upsert external system: ',
    );
    if (!bootstrap.ok) {
      errors.push(bootstrap.error);
      return {
        result: this.importResults.result({ imported, errors }),
        playerIdsByPid,
        teamEraIdsByPid,
        eraIdsByPid,
        positionsUsedByEra,
        scrapedSppByPlayerId,
        insertedPlayerIds,
        advancementsByPlayerId,
      };
    }
    const [bblSystemId] = bootstrap.ids;

    const eras = this.eraConfig.getEras();

    // One round trip for the whole run: every era referenced here was
    // upserted moments ago by the eras step, so it is already in the
    // database and resolvable by the same external id (its name) that step
    // wrote. Resolved once into a name-keyed map so the per-player loop below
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

    const raceBblIdByDbId = new Map<number, string>();
    for (const [bblId, info] of racesByBblId) {
      raceBblIdByDbId.set(info.id, bblId);
    }

    // One round trip for the whole run: every position referenced here was
    // upserted moments ago by the positions step, so it is already in the
    // database and resolvable by its composite typId-raceBblId external id.
    // A first pass over the player pages (this service cannot know which
    // positions it needs until it has seen every player's typId and team)
    // collects the distinct refs; the per-player loop below then resolves
    // each player's position from the one batched result.
    const positionRefs = new Set<string>();
    for await (const page of this.sourceReader.pages(PLAYER_PAGE_TYPE)) {
      try {
        const player = this.playerPageParser.extractPlayer(page);
        if (!player) {
          continue;
        }
        const team = teamsByCode.get(player.teamCode);
        if (!team) {
          continue;
        }
        const raceBblId = raceBblIdByDbId.get(
          this.upsertFieldNarrowing.resolveDefiniteRaceId(team),
        );
        if (raceBblId === undefined) {
          continue;
        }
        positionRefs.add(`${player.typId}-${raceBblId}`);
      } catch {
        // A bad team (e.g. no resolvable race id) is skipped here; the main
        // loop below re-processes this page inside its own try/catch and
        // records the actual error for it.
        continue;
      }
    }
    const positionIds = await this.lookup.lookupMap(
      'position',
      [...positionRefs].map((externalId) => ({
        externalSystemId: bblSystemId,
        externalId,
      })),
    );
    this.resolvedReferences.recordTransportFailure(positionIds, errors);

    const eraByOverriddenPid = new Map<number, (typeof eras)[number]>();
    for (const era of eras) {
      for (const pid of era.players.playerIdOverrides ?? []) {
        eraByOverriddenPid.set(pid, era);
      }
    }
    const eraByOverriddenTeamCode = new Map<string, (typeof eras)[number]>();
    for (const era of eras) {
      for (const teamCode of era.teams?.teamCodeOverrides ?? []) {
        eraByOverriddenTeamCode.set(teamCode, era);
      }
    }

    for await (const page of this.sourceReader.pages(PLAYER_PAGE_TYPE)) {
      try {
        const player = this.playerPageParser.extractPlayer(page);
        if (!player) {
          errors.push(
            this.importResults.error({
              item: { pid: page.params.pid },
              message: `Failed to parse player page for pid "${String(page.params.pid)}": missing pid, <h1>, player header, position link, team link, or characteristics line.`,
            }),
          );
          continue;
        }

        const pidNumber = Number(player.pid);
        const era =
          eraByOverriddenTeamCode.get(player.teamCode) ??
          eraByOverriddenPid.get(pidNumber) ??
          eras.find(
            (e) =>
              e.players.autoAssignByPlayerId &&
              e.players.firstPlayerId !== undefined &&
              pidNumber >= e.players.firstPlayerId &&
              (e.players.lastPlayerId === undefined ||
                pidNumber <= e.players.lastPlayerId),
          );
        if (!era) {
          errors.push(
            this.importResults.error({
              item: { pid: player.pid, name: player.name },
              message: `Skipped player "${player.name}" (${player.pid}): no era range contains this player id`,
            }),
          );
          continue;
        }

        const eraId = eraIdsByName.get(era.identity.name);
        if (eraId === undefined) {
          errors.push(
            this.resolvedReferences.unresolvedError(
              resolvedEraIds,
              this.importResults.error({
                item: { pid: player.pid, era: era.identity.name },
                message: `Skipped player "${player.name}" (${player.pid}): era "${era.identity.name}" not imported`,
              }),
            ),
          );
          continue;
        }

        // An era can span several rules sets, linked chronologically
        // oldest-first in the curated catalog; the last one is the era's most
        // current, and is what a BB2020-era scrape of the player's
        // characteristics is measured against. An era the eras step did not
        // return, or one with no linked rules set, has no name here and takes
        // the "not imported" path below.
        const rulesSetName = erasByName
          .get(era.identity.name)
          ?.rulesSetNames.at(-1);
        const rulesSet =
          rulesSetName === undefined
            ? undefined
            : rulesSetsByName.get(rulesSetName);
        if (!rulesSet) {
          errors.push(
            this.importResults.error({
              item: {
                pid: player.pid,
                era: era.identity.name,
                rulesSet: rulesSetName,
              },
              message: `Skipped player "${player.name}" (${player.pid}): rules set "${rulesSetName ?? '?'}" for era "${era.identity.name}" not imported`,
            }),
          );
          continue;
        }

        const team = teamsByCode.get(player.teamCode);
        if (!team) {
          errors.push(
            this.importResults.error({
              item: { pid: player.pid, teamCode: player.teamCode },
              message: `Skipped player "${player.name}" (${player.pid}): team "${player.teamCode}" not imported`,
            }),
          );
          continue;
        }

        const upsertedTeam = await this.teamsImport.upsert(
          { ...team, eras: [eraId] },
          errors,
        );
        if (!upsertedTeam) {
          continue;
        }
        const teamEra = upsertedTeam.eras.find((e) => e.eraId === eraId);
        if (!teamEra) {
          errors.push(
            this.importResults.error({
              item: { pid: player.pid, team: team.name, eraId },
              message: `Skipped player "${player.name}" (${player.pid}): could not resolve team era`,
            }),
          );
          continue;
        }

        const raceBblId = raceBblIdByDbId.get(
          this.upsertFieldNarrowing.resolveDefiniteRaceId(team),
        );
        const positionId =
          raceBblId !== undefined
            ? positionIds.get(
                this.lookup.keyOf({
                  externalSystemId: bblSystemId,
                  externalId: `${player.typId}-${raceBblId}`,
                }),
              )
            : undefined;
        if (positionId === undefined) {
          const error = this.importResults.error({
            item: {
              pid: player.pid,
              typId: player.typId,
              raceBblId,
            },
            message: `Skipped player "${player.name}" (${player.pid}): no position for ${player.typId}-${raceBblId ?? '?'}`,
          });
          errors.push(
            raceBblId === undefined
              ? error
              : this.resolvedReferences.unresolvedError(positionIds, error),
          );
          continue;
        }

        // BBL only ever shows BB2020 notation, so a player whose era
        // predates it needs their Agility/Armour rewritten into the notation
        // their own rules set declares.
        const agility = this.notationConversion.convertAgility(
          player.characteristics.agility,
          rulesSet.agilityFormat,
        );
        // Two distinct states: a rules set with no Passing concept at all
        // stores null, while a rules set that has Passing stores 0 for a
        // player who cannot pass (the page's "-"). BBL's BB2020 migration
        // wrote a Passing value onto most players, so the page's own figure
        // is never what decides this — the era's rules set is.
        const passing =
          rulesSet.passingFormat === 'absent'
            ? null
            : (player.characteristics.passing ?? 0);
        const armour = this.notationConversion.convertArmour(
          player.characteristics.armour,
          rulesSet.armourFormat,
        );
        const parsedAdvancements = {
          skills: player.skills,
          characteristicIncreases: player.characteristicIncreases,
        };
        // A BBL team player page only ever links one of the race's team
        // positions, so every BBL player counts as in a basic position.
        const isJourneyman =
          this.journeymanRule.decide({
            name: player.name,
            isBasicPosition: true,
            sighting: 'roster',
            lonerListed:
              this.journeymanAdvancements.listsLoner(parsedAdvancements),
          }) === true;
        const upserted = await this.playersImport.upsertPlayerResult(
          {
            name: player.name,
            teamEraId: teamEra.id,
            positionId,
            move: player.characteristics.move,
            strength: player.characteristics.strength,
            agility,
            passing,
            armour,
            ...player.lastingInjuries,
            // Sent on every run, so a re-run updates an existing player's
            // status (e.g. one who has died since the previous import).
            status: player.status,
            isJourneyman,
            rulesSetId: rulesSet.id,
            externalIds: [
              { externalSystemId: bblSystemId, externalId: player.pid },
            ],
          },
          errors,
        );
        if (upserted) {
          imported += 1;
          playerIdsByPid.set(player.pid, upserted.id);
          teamEraIdsByPid.set(player.pid, teamEra.id);
          eraIdsByPid.set(player.pid, eraId);
          positionsUsedByEra.add(`${positionId}:${eraId}`);
          scrapedSppByPlayerId.set(upserted.id, {
            scrapedTotal: player.sppTotal,
            reportedUnspentSpp: player.reportedUnspentSpp,
          });
          if (upserted.created) {
            insertedPlayerIds.push(upserted.id);
          }
          advancementsByPlayerId.set(
            upserted.id,
            isJourneyman
              ? this.journeymanAdvancements.withoutGainedLoner(
                  parsedAdvancements,
                )
              : parsedAdvancements,
          );
        }
      } catch (error) {
        errors.push(this.pageParseError.build(page.params, 'player', error));
        continue;
      }
    }

    return {
      result: this.importResults.result({ imported, errors }),
      playerIdsByPid,
      teamEraIdsByPid,
      eraIdsByPid,
      positionsUsedByEra,
      scrapedSppByPlayerId,
      insertedPlayerIds,
      advancementsByPlayerId,
    };
  }
}
