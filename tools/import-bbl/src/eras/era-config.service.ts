import type { CompetitionType } from '@blood-bowl-tracker/domain-enums';
import { ConfigErrorMessageService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import { ImportBblConfigService } from '../config/import-bbl-config.service';
import { eraConfigSchema, leaguesShellSchema } from './era-config.schema';

/**
 * One competition hard-assigned to an era and forced to a type, regardless
 * of match dates. startDate/endDate are only consulted by the competitions
 * import's override path when it finds no match dates to derive a range
 * from; ignored otherwise (an overridden competition that has matches always
 * derives its dates from those instead). endDate is optional; startDate is
 * required only in that no-matches case, so it is optional on the type here
 * -- an override for a competition that does have matches never needs one --
 * but a match-less override with no startDate is skipped at import time with
 * a recorded error.
 */
export interface CompetitionOverride {
  bblId: string;
  type: CompetitionType;
  startDate?: string;
  endDate?: string;
}

export interface EraConfig {
  /**
   * Name of the league this era belongs to, stamped by getEras() from the
   * containing leagues[] entry. Used to name both leagues when an era name
   * is reused across them. Optional on the type because hand-built test
   * fixtures may omit it; getEras() always sets it.
   */
  leagueName?: string;
  /**
   * Where this era sits in import-bbl-config.json5, such as
   * `leagues[1].eras[0]`, stamped by getEras(). Config errors about the
   * era's contents start with it. Optional on the type because hand-built
   * test fixtures may omit it; getEras() always sets it.
   */
  location?: string;
  /**
   * The era's name, which is also how the eras step finds the curated era
   * (by its Name external id). The era's league, dates and rules sets are the
   * curated catalog's (batch 001) and are read back from the era upsert.
   */
  identity: {
    name: string;
  };
  dates: {
    /**
     * When false, this era is excluded from the match-date -> era resolution
     * scan (bbl-competitions-import), which reads the curated era's dates.
     * Override lists resolve competitions regardless.
     */
    autoAssignByDate: boolean;
  };
  players: {
    /** Required when autoAssignByPlayerId is true; optional otherwise. */
    firstPlayerId?: number;
    lastPlayerId?: number;
    /**
     * When false, this era is excluded from the pid-range fallback scan
     * (bbl-players-import). Override lists still pin players to the era.
     */
    autoAssignByPlayerId: boolean;
    /**
     * Explicit pids assigned to this era regardless of firstPlayerId/
     * lastPlayerId, for players drafted right at an era boundary whose pid
     * lands on the "wrong" side of the range split. Checked before the range.
     */
    playerIdOverrides?: number[];
  };
  competitions?: {
    /**
     * Competitions hard-assigned to this era and forced to a type, regardless
     * of match dates -- for a competition with a genuinely empty match list,
     * or whose date span would otherwise misclassify its type. Checked
     * before the match-date scan, so unaffected by autoAssignByDate. A
     * competition bblId may appear in only one override, in only one era,
     * across all eras.
     */
    overrides?: CompetitionOverride[];
  };
  teams?: {
    /** Team codes whose players are pinned to this era regardless of pid. */
    teamCodeOverrides?: string[];
  };
  matches?: {
    /**
     * BBL match-id pairs to merge into one match. Per-pair and cross-era
     * uniqueness validation lives in MatchMergeConfigService, which flattens
     * these across all eras — so the entries are carried untyped here.
     * Optional: an era may carry only categoryOverrides.
     */
    merges?: unknown[];
    /**
     * Explicit match-category assignments for matches the keyword classifier
     * cannot recognize (thematic cup finals such as "Bierhallentodball", or
     * stage-like names it deliberately refuses to guess at). Per-entry shape
     * and cross-era uniqueness validation lives in
     * MatchCategoryConfigService, so entries are carried untyped here.
     */
    categoryOverrides?: unknown[];
    /**
     * Explicit match outcomes for matches whose winner cannot be determined
     * from scores plus the source's own placement data (or that the source
     * gets wrong). Per-entry shape and cross-era uniqueness validation lives
     * in MatchResultConfigService, so entries are carried untyped here.
     */
    resultOverrides?: unknown[];
  };
  /**
   * Position availability overrides for this era, for cases where the
   * zero-players heuristic mis-decides a position's availability. The era is
   * implied by the containing era block (no eraId field).
   */
  positions?: {
    /** BBL position typId. */
    positionId: string;
    /** BBL race bblId. */
    raceId: string;
    available: boolean;
  }[];
}

@Injectable()
export class EraConfigService {
  constructor(
    private readonly config: ImportBblConfigService,
    private readonly messages: ConfigErrorMessageService,
  ) {}

  /**
   * The eras the BBL leagues played through, supplied via leagues[].eras in
   * import-bbl-config.json5 (not parsed from the source data). Each league
   * entry's eras are flattened into one list and stamped with that league's
   * name and the era's location in the file. Each era is seven nested groups:
   * identity, dates, players (all required), and optional competitions,
   * teams, matches, positions. See EraConfig for field meanings.
   */
  getEras(): EraConfig[] {
    const leaguesRaw = this.config.get<unknown>('leagues');
    if (leaguesRaw === undefined) {
      throw new Error(
        'leagues is not set in import-bbl-config.json5. Set it to a ' +
          'non-empty array of leagues, each with a name and an eras ' +
          'array, e.g. [{ name: "tLoEG", eras: [ ... ] }].',
      );
    }
    const leagues = leaguesShellSchema.safeParse(leaguesRaw);
    if (!leagues.success) {
      throw new Error(
        leagues.error.issues[0].path.length === 0
          ? 'leagues in import-bbl-config.json5 must be a non-empty array of leagues.'
          : this.messages.format('leagues', leagues.error),
      );
    }

    const eras: EraConfig[] = [];
    leagues.data.forEach((league, leagueIndex) => {
      league.eras.forEach((entry, eraIndex) => {
        const location = `leagues[${leagueIndex}].eras[${eraIndex}]`;
        const parsed = eraConfigSchema.safeParse(entry);
        if (!parsed.success) {
          throw new Error(this.messages.format(location, parsed.error));
        }
        this.assertOverriddenCompetitionsUniqueWithinEra(parsed.data, location);
        eras.push({ ...parsed.data, leagueName: league.name, location });
      });
    });

    const eraNameSeen = new Map<string, string>();
    for (const era of eras) {
      const existing = eraNameSeen.get(era.identity.name);
      if (existing !== undefined) {
        throw new Error(
          `leagues: era name "${era.identity.name}" is used in more than one ` +
            `league (leagues "${existing}" and "${era.leagueName}"). Era names ` +
            `must be unique across all leagues.`,
        );
      }
      // era.leagueName is always set here: every entry in `eras` was just
      // constructed above from a validated, non-empty league name.
      eraNameSeen.set(era.identity.name, era.leagueName as string);
    }

    const eraNameByOverriddenPid = new Map<number, string>();
    for (const era of eras) {
      for (const pid of era.players.playerIdOverrides ?? []) {
        const existing = eraNameByOverriddenPid.get(pid);
        if (existing !== undefined) {
          throw new Error(
            `leagues: player id ${pid} appears in playerIdOverrides for both "${existing}" and "${era.identity.name}".`,
          );
        }
        eraNameByOverriddenPid.set(pid, era.identity.name);
      }
    }

    const eraNameByOverriddenCompetitionId = new Map<string, string>();
    for (const era of eras) {
      for (const override of era.competitions?.overrides ?? []) {
        const existing = eraNameByOverriddenCompetitionId.get(override.bblId);
        if (existing !== undefined) {
          throw new Error(
            `leagues: competition id ${override.bblId} appears in competitions.overrides for both "${existing}" and "${era.identity.name}".`,
          );
        }
        eraNameByOverriddenCompetitionId.set(override.bblId, era.identity.name);
      }
    }

    const eraNameByOverriddenTeamCode = new Map<string, string>();
    for (const era of eras) {
      for (const teamCode of era.teams?.teamCodeOverrides ?? []) {
        const existing = eraNameByOverriddenTeamCode.get(teamCode);
        if (existing !== undefined) {
          throw new Error(
            `leagues: team code ${teamCode} appears in teamCodeOverrides for both "${existing}" and "${era.identity.name}".`,
          );
        }
        eraNameByOverriddenTeamCode.set(teamCode, era.identity.name);
      }
    }

    return eras;
  }

  /**
   * A competition id may appear in only one override within a single era.
   * This is a post-parse business rule, since it is cross-entry (across the
   * overrides array) rather than a single entry's own shape.
   */
  private assertOverriddenCompetitionsUniqueWithinEra(
    era: { competitions?: { overrides?: CompetitionOverride[] } },
    location: string,
  ): void {
    const seenInEra = new Set<string>();
    for (const override of era.competitions?.overrides ?? []) {
      if (seenInEra.has(override.bblId)) {
        throw new Error(
          `${location}.competitions.overrides: competition id ${override.bblId} appears more than once.`,
        );
      }
      seenInEra.add(override.bblId);
    }
  }
}
