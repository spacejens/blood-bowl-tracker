import { ConfigErrorMessageService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { ImportBblConfigService } from '../config/import-bbl-config.service';
import {
  type competitionOverrideSchema,
  eraConfigSchema,
  leaguesShellSchema,
} from './era-config.schema';

/** One competition override; see competitionOverrideSchema. */
export type CompetitionOverride = z.infer<typeof competitionOverrideSchema>;

type ParsedEraConfig = z.infer<typeof eraConfigSchema>;

/**
 * One era as parsed by eraConfigSchema, which documents its fields, plus
 * where getEras() found it.
 */
export interface EraConfig extends ParsedEraConfig {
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
   * teams, matches, positions. See eraConfigSchema for field meanings.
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
        leagues.error.issues.at(0)?.path.length === 0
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
    era: Pick<ParsedEraConfig, 'competitions'>,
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
