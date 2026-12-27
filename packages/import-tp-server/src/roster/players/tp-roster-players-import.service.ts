import type {
  ImportError,
  TpImportedPlayer,
  TpMatchEmbeddedPlayer,
  UnspentSppSnapshot,
  UpsertPlayer,
  UpsertPlayerCharacteristics,
} from '@blood-bowl-tracker/api-contract';
import { UpsertPlayerSchema } from '@blood-bowl-tracker/api-contract';
import type { PlayerCharacteristicCounts } from '@blood-bowl-tracker/domain-enums';
import { PlayersService } from '@blood-bowl-tracker/game-data';
import type { TpPlayerSppReading } from '@blood-bowl-tracker/import-shared';
import {
  TpPlayerFreshnessService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpRoster, TpRosterPlayer } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import type { TpRosterContext } from '../tp-roster-context.service';
import type { IncreaseBaselineCache } from './tp-characteristic-increases.service';
import { TpCharacteristicIncreasesService } from './tp-characteristic-increases.service';
import { TpJourneymanService } from './tp-journeyman.service';
import type { TpLastingInjuriesPayload } from './tp-lasting-injury-builder.service';
import { TpLastingInjuryBuilderService } from './tp-lasting-injury-builder.service';
import { TpMercenaryCharacteristicsService } from './tp-mercenary-characteristics.service';
import { TpPlayerCharacteristicsBuilderService } from './tp-player-characteristics-builder.service';
import type {
  MercenaryPositionCache,
  ResolvedPlayerPosition,
} from './tp-player-position.service';
import { TpPlayerPositionService } from './tp-player-position.service';
import { TpPlayerStatusService } from './tp-player-status.service';

/** Options for {@link TpRosterPlayersImportService.importPlayers}. */
export interface ImportRosterPlayersOptions {
  roster: TpRoster;
  /** This roster's players seen only in match snapshots. */
  matchEmbeddedPlayers: TpMatchEmbeddedPlayer[];
  context: TpRosterContext;
  /** The team's team-era row for the context's era. */
  teamEraId: number;
  /**
   * When true, the players' `spp_total` is left alone: the caller writes it
   * afterwards through `players.syncReportedSppAdjustments`, from the
   * `reportedSppTotal` this import returns.
   */
  deferSppTotal: boolean | undefined;
  /**
   * Loner's skillMasterIds, read from the roster JSON. Without them a roster
   * entry's Loner cannot be checked.
   */
  lonerMasterIds: ReadonlySet<number> | undefined;
  errors: ImportError[];
}

/** What one roster's player import did. */
export interface TpRosterPlayersOutcome {
  imported: number;
  importedPlayers: TpImportedPlayer[];
  /** The position of every imported mercenary hire, in import order. */
  mercenaryPositionIds: number[];
  /**
   * Each imported player's characteristic increases, by database player id,
   * for the skills sync to send as advancement rows. A player whose counts
   * are neither stated by the roster nor derivable has no entry.
   */
  increasesByPlayerId: Map<number, PlayerCharacteristicCounts>;
  /**
   * Database ids of the players imported as journeymen, whose gained Loner
   * the skills sync leaves out.
   */
  journeymanPlayerIds: Set<number>;
}

/** An entry's unspent SPP and the career total reported beside it. */
type UnspentSource = Pick<
  TpMatchEmbeddedPlayer,
  'starPlayerPoints' | 'totalStarPlayerPoints'
>;

@Injectable()
export class TpRosterPlayersImportService {
  constructor(
    private readonly positions: TpPlayerPositionService,
    private readonly players: PlayersService,
    private readonly characteristicsBuilder: TpPlayerCharacteristicsBuilderService,
    private readonly mercenaryCharacteristics: TpMercenaryCharacteristicsService,
    private readonly lastingInjuryBuilder: TpLastingInjuryBuilderService,
    private readonly characteristicIncreases: TpCharacteristicIncreasesService,
    private readonly status: TpPlayerStatusService,
    private readonly recorder: UpsertRecorderService,
    private readonly journeymen: TpJourneymanService,
    private readonly freshness: TpPlayerFreshnessService,
  ) {}

  /**
   * Upserts every player of one roster into its team era. The roster file
   * lists the roster's composition only as of when it was fetched, so its
   * players are unioned with `matchEmbeddedPlayers` (players seen only in
   * match snapshots — a player who has since left is still referenced by
   * match events); the roster file wins for any id both list, being the
   * freshest, except for the career SPP total, which only ever grows and so
   * takes the highest value seen; it is returned per player, and stored
   * unless the caller defers it. TP's unspent figure is returned with the
   * total of the very entry it came from: the roster file's own entry, or,
   * only for a player this roster file does not list, the freshest
   * match-embedded entry that carries one. Players carry
   * only a TP external id (their `lineUps[].id`), never a Name one: player
   * names are not unique. Each player's status is sent whenever TP's data
   * establishes one, so a re-import replaces one the player no longer has,
   * and left out when it establishes none, so the stored status is kept; a
   * roster file and a match snapshot count equally for deciding a player is
   * active. Each player's journeyman marker is sent
   * as TpJourneymanService decides it, and left out when it decides none; a
   * match-snapshot-only player is read by the Loner ids its snapshot lists,
   * named for the whole roster in one lookup.
   */
  async importPlayers({
    roster,
    matchEmbeddedPlayers,
    context,
    teamEraId,
    deferSppTotal,
    lonerMasterIds,
    errors,
  }: ImportRosterPlayersOptions): Promise<TpRosterPlayersOutcome> {
    const merged = this.mergePlayers(roster.players, matchEmbeddedPlayers);
    const catalogPositionIds = await this.positions.resolveCatalogPositions({
      players: merged,
      tpSystemId: context.tpSystemId,
    });
    const rosterEntries = new Map(
      roster.players.map((entry) => [entry.id, entry]),
    );
    const lineUpLonerMasterIds = await this.journeymen.lineUpLonerMasterIds({
      players: merged.filter((player) => !rosterEntries.has(player.id)),
      rosterLonerMasterIds: lonerMasterIds,
      tpSystemId: context.tpSystemId,
      errors,
    });
    const matchEntries = this.freshestUnspentMatchEntries(matchEmbeddedPlayers);
    const mercenaryCache: MercenaryPositionCache = new Map();
    const baselineCache = this.characteristicIncreases.newCache();
    const outcome: TpRosterPlayersOutcome = {
      imported: 0,
      importedPlayers: [],
      mercenaryPositionIds: [],
      increasesByPlayerId: new Map(),
      journeymanPlayerIds: new Set(),
    };

    for (const player of merged) {
      const position = await this.positions.forPlayer({
        player,
        catalogPositionIds,
        context,
        mercenaryCache,
        errors,
      });
      if (position === undefined) {
        continue;
      }
      const isRosterEntry = rosterEntries.has(player.id);
      const { data, increases, isJourneyman } = await this.buildPayload({
        player,
        position,
        roster,
        isRosterEntry,
        lonerMasterIds: isRosterEntry ? lonerMasterIds : lineUpLonerMasterIds,
        context,
        teamEraId,
        deferSppTotal,
        baselineCache,
        errors,
      });
      const upserted = await this.recorder.record({
        run: () => this.players.upsert(UpsertPlayerSchema.parse(data)),
        item: data,
        errors,
        buildErrorMessage: (error) =>
          `Failed to import player "${player.name}": ${this.recorder.messageOf(error)}`,
      });
      if (upserted === undefined) {
        continue;
      }
      outcome.imported += 1;
      if (increases !== undefined) {
        outcome.increasesByPlayerId.set(upserted.player.id, increases);
      }
      if (isJourneyman === true) {
        outcome.journeymanPlayerIds.add(upserted.player.id);
      }
      const snapshot = this.unspentSnapshot(
        rosterEntries.get(player.id) ??
          this.unlistedMatchEntry(rosterEntries, matchEntries, player.id),
      );
      outcome.importedPlayers.push({
        lineUpId: player.id,
        playerId: upserted.player.id,
        created: upserted.created,
        reportedSppTotal: player.totalStarPlayerPoints,
        ...(snapshot === undefined ? {} : { unspentSppSnapshot: snapshot }),
      });
      if (position.mercenary !== undefined) {
        outcome.mercenaryPositionIds.push(position.positionId);
      }
    }
    await this.retireDepartedPlayers({
      roster,
      presentIds: merged.map((player) => player.id),
      context,
      teamEraId,
      errors,
    });
    return outcome;
  }

  /**
   * The entry's unspent SPP with that entry's own total. The merged player's
   * total may be another entry's higher one, which the unspent figure was
   * never reported against.
   */
  private unspentSnapshot(
    entry: UnspentSource | undefined,
  ): UnspentSppSnapshot | undefined {
    return entry?.starPlayerPoints === undefined
      ? undefined
      : {
          unspentSpp: entry.starPlayerPoints,
          snapshotSppTotal: entry.totalStarPlayerPoints,
        };
  }

  /**
   * The match-embedded entry to take a player's unspent figure from, only
   * when this roster file does not list the player at all: a player still on
   * the roster is covered by the roster file's own entry (even one with no
   * unspent figure), so a match entry is never mixed in for him.
   */
  private unlistedMatchEntry(
    rosterEntries: Map<number, TpRosterPlayer>,
    matchEntries: Map<number, TpMatchEmbeddedPlayer>,
    playerId: number,
  ): TpMatchEmbeddedPlayer | undefined {
    return rosterEntries.has(playerId) ? undefined : matchEntries.get(playerId);
  }

  /**
   * Per player, the freshest match-embedded entry carrying an unspent figure.
   * One entry's unspent figure and total are never mixed with another's.
   */
  private freshestUnspentMatchEntries(
    matchEmbeddedPlayers: TpMatchEmbeddedPlayer[],
  ): Map<number, TpMatchEmbeddedPlayer> {
    const freshest = new Map<number, TpMatchEmbeddedPlayer>();
    for (const entry of matchEmbeddedPlayers) {
      if (entry.starPlayerPoints === undefined) {
        continue;
      }
      const known = freshest.get(entry.id);
      if (
        this.freshness.isFresher(
          this.reading(entry),
          known === undefined ? undefined : this.reading(known),
        )
      ) {
        freshest.set(entry.id, entry);
      }
    }
    return freshest;
  }

  private reading(entry: UnspentSource): TpPlayerSppReading {
    return {
      sppTotal: entry.totalStarPlayerPoints,
      unspentSpp: entry.starPlayerPoints,
    };
  }

  /**
   * A roster file lists only a team's current players, and a match snapshot
   * covers the rest of those a match event can name, so a stored TP player of
   * the team era that appears in neither has left the team and becomes
   * `retired` (fired and retired are the same thing in TP) — unless already
   * `dead`, which is never downgraded; a player who died but whose match has
   * not been imported yet reads `retired` until that match import sets `dead`.
   * A player whose own upsert failed still counts as present, so a transient
   * failure never retires him. Skipped when the roster file lists no players:
   * a truncated or failed roster must never retire a whole team. Only players
   * with a numeric TP external id (a `lineUps` id) are considered, so
   * inducement hires, whose ids start with `star-`, are left alone. A failure
   * is recorded and does not affect the players already imported.
   */
  private async retireDepartedPlayers(options: {
    roster: TpRoster;
    presentIds: number[];
    context: TpRosterContext;
    teamEraId: number;
    errors: ImportError[];
  }): Promise<void> {
    const { roster, presentIds, context, teamEraId, errors } = options;
    if (roster.players.length === 0) {
      return;
    }
    await this.recorder.record({
      run: () =>
        this.players.retireAbsentExternalPlayers({
          teamEraId,
          externalSystemId: context.tpSystemId,
          presentExternalIds: presentIds.map(String),
        }),
      item: { teamEraId },
      errors,
      buildErrorMessage: (error) =>
        `Failed to retire players who left the roster: ${this.recorder.messageOf(error)}`,
    });
  }

  /**
   * Match snapshots first, then the roster file's own players over them, so
   * a departed player is kept and the roster file wins on a shared id; every
   * player's SPP total is the highest either source reported.
   * A match-embedded entry is a `TpRosterPlayer` without the roster-only
   * fields, since that is the base `TpRosterPlayer` extends.
   */
  private mergePlayers(
    rosterPlayers: TpRosterPlayer[],
    matchEmbeddedPlayers: TpMatchEmbeddedPlayer[],
  ): TpRosterPlayer[] {
    const merged = new Map<number, TpRosterPlayer>();
    for (const player of [...matchEmbeddedPlayers, ...rosterPlayers]) {
      merged.set(player.id, player);
    }
    const maxSpp = new Map<number, number>();
    for (const player of [...rosterPlayers, ...matchEmbeddedPlayers]) {
      maxSpp.set(
        player.id,
        Math.max(
          maxSpp.get(player.id) ?? player.totalStarPlayerPoints,
          player.totalStarPlayerPoints,
        ),
      );
    }
    return merged
      .values()
      .map((player) => ({
        ...player,
        totalStarPlayerPoints:
          maxSpp.get(player.id) ?? player.totalStarPlayerPoints,
      }))
      .toArray();
  }

  /**
   * One player's upsert payload. TP embeds every roster player's own current
   * characteristics; a match-snapshot-only player carries none and sends
   * none, leaving stored values untouched. A mercenary hire carries none
   * anywhere, so it falls back to the curated values — checked only after
   * its own, so a future TP payload that embeds real ones still wins.
   *
   * The increase counts, returned beside the payload rather than in it, are
   * TP's own when the roster states its players' modifiers, whatever else is
   * known about the player, and otherwise those `derivedIncreases` works out.
   */
  private async buildPayload(options: {
    player: TpRosterPlayer;
    position: ResolvedPlayerPosition;
    roster: TpRoster;
    isRosterEntry: boolean;
    lonerMasterIds: ReadonlySet<number> | undefined;
    context: TpRosterContext;
    teamEraId: number;
    deferSppTotal: boolean | undefined;
    baselineCache: IncreaseBaselineCache;
    errors: ImportError[];
  }): Promise<{
    data: UpsertPlayer;
    increases: PlayerCharacteristicCounts | undefined;
    isJourneyman: boolean | undefined;
  }> {
    const {
      player,
      position,
      roster,
      isRosterEntry,
      lonerMasterIds,
      context,
      teamEraId,
      deferSppTotal,
      baselineCache,
      errors,
    } = options;
    const { rulesSet } = context;
    let characteristics: UpsertPlayerCharacteristics | undefined =
      this.characteristicsBuilder.forRosterPlayer({
        characteristics: player.characteristics,
        rulesSetId: rulesSet?.id,
      });
    if (characteristics === undefined && position.mercenary !== undefined) {
      characteristics = this.mercenaryCharacteristics.forRosterPlayer({
        curated: position.mercenary,
        positionName: player.fallbackPositionName,
        player: { id: player.id, name: player.name },
        rulesSet:
          rulesSet === undefined
            ? undefined
            : { id: rulesSet.id, name: rulesSet.name },
        errors,
      });
    }
    const lastingInjuries = this.lastingInjuryBuilder.forRosterPlayer({
      player,
      rulesSet,
    });
    const increases =
      player.characteristicModifiers?.increases ??
      (await this.derivedIncreases({
        player,
        positionId: position.positionId,
        characteristics,
        reductions: lastingInjuries,
        rulesSet,
        baselineCache,
        errors,
      }));
    const isJourneyman = this.journeymen.decide({
      player,
      position,
      roster,
      isRosterEntry,
      lonerMasterIds,
    });
    const status = this.status.forPlayer({
      state: player.state,
      isActive: player.isActive,
    });

    const data: UpsertPlayer = {
      name: player.name,
      teamEraId,
      positionId: position.positionId,
      // Deferred: the bulk import writes spp_total through the reported
      // adjustments step instead, so each run has one writer.
      ...(deferSppTotal === true
        ? {}
        : { sppTotal: player.totalStarPlayerPoints }),
      ...characteristics,
      ...lastingInjuries,
      // Sent whenever TP establishes one, so a re-import replaces a status
      // the player no longer has. An entry that establishes none (no
      // isActive, no status bit) says nothing, so the stored status, from
      // an earlier import or a manual fill, is kept.
      ...(status === undefined ? {} : { status }),
      ...(isJourneyman === undefined ? {} : { isJourneyman }),
      externalIds: [
        { externalSystemId: context.tpSystemId, externalId: String(player.id) },
      ],
    };
    return { data, increases, isJourneyman };
  }

  /**
   * The increase counts of a player whose roster does not state them,
   * measured against the player's embedded position template (the same
   * reference the reduction counts use), with TP's literal 0 for a missing
   * Passing turned into null when the rules set declares no Passing. A
   * player with no characteristics, or an era with no single rules set, has
   * none.
   */
  private async derivedIncreases(options: {
    player: TpRosterPlayer;
    positionId: number;
    characteristics: UpsertPlayerCharacteristics | undefined;
    reductions: TpLastingInjuriesPayload | undefined;
    rulesSet: TpRosterContext['rulesSet'];
    baselineCache: IncreaseBaselineCache;
    errors: ImportError[];
  }): Promise<PlayerCharacteristicCounts | undefined> {
    const { player, characteristics, rulesSet } = options;
    if (characteristics === undefined || rulesSet === undefined) {
      return undefined;
    }
    return this.characteristicIncreases.forPlayer({
      player: {
        label: `player "${player.name}" (${player.id})`,
        positionId: options.positionId,
      },
      rulesSet,
      current: {
        move: characteristics.move,
        strength: characteristics.strength,
        agility: characteristics.agility,
        passing: characteristics.passing,
        armour: characteristics.armour,
      },
      reductions: options.reductions,
      baseline:
        player.positionTemplate === undefined
          ? undefined
          : {
              ...player.positionTemplate,
              passing:
                rulesSet.passingFormat === 'absent'
                  ? null
                  : player.positionTemplate.passing,
            },
      cache: options.baselineCache,
      errors: options.errors,
    });
  }
}
