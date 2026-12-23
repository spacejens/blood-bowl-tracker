import type {
  Era,
  UpsertBounty,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import type {
  BatchBuffer,
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  BountiesImportService,
  ExternalSystemBootstrapService,
  ImportResultService,
} from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import type { BblMatchDeath } from '../match-events/bbl-match-events-import.service';
import type { BblImportedMatch } from '../matches/bbl-matches-import.service';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import { BblBountyKillerService } from './bbl-bounty-killer.service';
import type { BblTeamEraContext } from './bbl-bounty-team-era.service';
import { BblBountyTeamEraService } from './bbl-bounty-team-era.service';
import type { BblBountyCard } from './bounty-page-parser';
import { BountyPageParser } from './bounty-page-parser';

export const BOUNTY_PAGE_TYPE = 'bo';

/** A bounty's reason cannot be empty; BBL shows none for some donations. */
const MISSING_REASON_PLACEHOLDER = '...';

/**
 * Stands in for the paying team code in the external id of a card that lists
 * no donations. No BBL team has this code, so the id cannot collide with a
 * donation's.
 */
const UNKNOWN_PAYER_CODE = 'unknown';

export interface ImportBblBountiesOptions {
  /** The teams step's payloads, re-sent to read each team's team eras. */
  teamsByCode: Map<string, UpsertTeam>;
  /** The eras step's curated eras, for each era's start and end dates. */
  erasByName: ReadonlyMap<string, Era>;
  playerIdsByPid: Map<string, number>;
  eraIdsByPid: Map<string, number>;
  importedMatchesByBblId: Map<string, BblImportedMatch>;
  deathsByMatchId: Map<number, BblMatchDeath[]>;
}

/** The fields that settle a bounty, written together with its outcome. */
type BountySettlement = Pick<
  UpsertBounty,
  | 'outcome'
  | 'settledAt'
  | 'claimingTeamEraId'
  | 'claimingPlayerId'
  | 'claimingMatchId'
>;

/** One card that is being imported, with what its bounties share. */
interface CardTarget {
  card: BblBountyCard;
  playerId: number;
  eraId: number;
  settlement: BountySettlement;
}

/** State shared by every card of one run. */
interface RunContext {
  options: ImportBblBountiesOptions;
  bblSystemId: number;
  eraById: Map<number, Era>;
  teamEras: BblTeamEraContext;
  batch: BatchBuffer<UpsertBounty>;
  errors: ImportError[];
}

@Injectable()
export class BblBountiesImportService {
  constructor(
    private readonly sourceReader: BblSourceReader,
    private readonly parser: BountyPageParser,
    private readonly bountiesImport: BountiesImportService,
    private readonly teamEra: BblBountyTeamEraService,
    private readonly killer: BblBountyKillerService,
    private readonly externalSystemBootstrap: ExternalSystemBootstrapService,
    private readonly importResults: ImportResultService,
    private readonly pageParseError: PageParseErrorService,
    private readonly eraEndDate: EraEndDateService,
  ) {}

  /**
   * Import every bounty on BBL's active and paid bounty pages: one bounty
   * per recorded donation, keyed `<pid>-<payingTeamCode>-<n>` under the BBL
   * external system, `<n>` numbering that team's donations on the card from
   * 1. A card that lists no donations is one bounty for its total with no
   * paying team, keyed `<pid>-unknown-1`. A paid card's bounties are claimed
   * in its match by the collecting team, naming the killer the match events
   * prove (a proven killer whose player cannot be found is left out, keeping
   * any killer stored earlier); an active card's escape at the end of
   * the player's era, or stay active while that era has no end date or its
   * last day has not passed. Whatever cannot be linked to already-imported
   * rows is skipped and recorded as an error. Idempotent, and silent: the
   * upsert announces nothing.
   */
  async importBounties(
    options: ImportBblBountiesOptions,
  ): Promise<{ result: ImportResult }> {
    let imported = 0;
    const errors: ImportError[] = [];

    const bootstrap = await this.externalSystemBootstrap.bootstrap(
      [{ name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' }],
      'Failed to upsert external system: ',
    );
    if (!bootstrap.ok) {
      errors.push(bootstrap.error);
      return { result: this.importResults.result({ imported, errors }) };
    }
    const [bblSystemId] = bootstrap.ids;

    const eraById = new Map(
      [...options.erasByName.values()].map((era) => [era.id, era]),
    );
    const run: RunContext = {
      options,
      bblSystemId,
      eraById,
      teamEras: { teamsByCode: options.teamsByCode, eraById, cache: new Map() },
      batch: this.bountiesImport.createBatch(errors),
      errors,
    };

    try {
      for await (const page of this.sourceReader.pages(BOUNTY_PAGE_TYPE)) {
        let cards: BblBountyCard[];
        try {
          cards = this.parser.parseBountyPage(page);
        } catch (error) {
          errors.push(this.pageParseError.build(page.params, 'bounty', error));
          continue;
        }
        for (const card of cards) {
          imported += await this.importCard(card, run);
        }
      }
    } finally {
      imported += await this.bountiesImport.flushBatch(run.batch);
    }

    return { result: this.importResults.result({ imported, errors }) };
  }

  /** Buffer one card's bounties; returns how many an auto-flush imported. */
  private async importCard(
    card: BblBountyCard,
    run: RunContext,
  ): Promise<number> {
    if (card.donations.length > 0) {
      this.checkTotal(card, run);
    }

    const playerId = run.options.playerIdsByPid.get(card.pid);
    const eraId = run.options.eraIdsByPid.get(card.pid);
    if (playerId === undefined || eraId === undefined) {
      this.skipCard(card, run, 'the player was not imported.');
      return 0;
    }
    const settlement = await this.settle({ card, eraId }, run);
    if (settlement === undefined) {
      return 0;
    }

    const target: CardTarget = { card, playerId, eraId, settlement };
    return card.donations.length === 0
      ? this.importUnknownPayer(target, run)
      : this.importDonations(target, run);
  }

  /** Reports a card whose donations do not add up to its total. */
  private checkTotal(card: BblBountyCard, run: RunContext): void {
    const donated = card.donations.reduce((sum, d) => sum + d.amount, 0);
    if (donated !== card.total) {
      run.errors.push(
        this.importResults.error({
          item: { pid: card.pid },
          message:
            `The bounty card for player ${card.pid} lists donations of ` +
            `${donated} gp but a total of ${card.total} gp; importing the ` +
            'donations as listed.',
        }),
      );
    }
  }

  /**
   * A card that lists no donations: BBL shows its total but not who put it
   * up, so it is one bounty for the total with no paying team.
   */
  private importUnknownPayer(
    { card, playerId, settlement }: CardTarget,
    run: RunContext,
  ): Promise<number> {
    return this.bountiesImport.addToBatch(run.batch, {
      playerId,
      payingTeamEraId: null,
      amount: card.total,
      reason: MISSING_REASON_PLACEHOLDER,
      ...settlement,
      externalIds: [
        {
          externalSystemId: run.bblSystemId,
          externalId: `${card.pid}-${UNKNOWN_PAYER_CODE}-1`,
        },
      ],
    });
  }

  /** One bounty per listed donation, from its paying team. */
  private async importDonations(
    { card, playerId, eraId, settlement }: CardTarget,
    run: RunContext,
  ): Promise<number> {
    let imported = 0;
    const ordinals = new Map<string, number>();
    for (const donation of card.donations) {
      const ordinal = (ordinals.get(donation.teamCode) ?? 0) + 1;
      ordinals.set(donation.teamCode, ordinal);
      const payingTeamEraId = await this.teamEra.resolve(
        { teamCode: donation.teamCode, eraId, context: run.teamEras },
        run.errors,
      );
      if (payingTeamEraId === undefined) {
        run.errors.push(
          this.importResults.error({
            item: { pid: card.pid, team: donation.teamCode },
            message:
              `Skipping the ${donation.amount} gp donation from team ` +
              `"${donation.teamCode}" on the bounty card for player ` +
              `${card.pid}: the team was not imported, or has no team era ` +
              "in the player's era and no unambiguous one to fall back to.",
          }),
        );
        continue;
      }
      imported += await this.bountiesImport.addToBatch(run.batch, {
        playerId,
        payingTeamEraId,
        amount: donation.amount,
        reason: donation.reason ?? MISSING_REASON_PLACEHOLDER,
        ...settlement,
        externalIds: [
          {
            externalSystemId: run.bblSystemId,
            externalId: `${card.pid}-${donation.teamCode}-${ordinal}`,
          },
        ],
      });
    }
    return imported;
  }

  /**
   * How every bounty on the card is settled, or undefined after recording
   * why the card must be skipped.
   */
  private async settle(
    { card, eraId }: { card: BblBountyCard; eraId: number },
    run: RunContext,
  ): Promise<BountySettlement | undefined> {
    if (card.paid === undefined) {
      const era = run.eraById.get(eraId);
      if (era === undefined) {
        this.skipCard(card, run, `the player's era (id ${eraId}) is unknown.`);
        return undefined;
      }
      const { endDate } = era;
      // A bounty in a running era stays active: one with no end date, or
      // one whose last day is not yet past.
      if (endDate === null) {
        return { outcome: 'active' };
      }
      if (!this.eraEndDate.hasEnded(endDate, new Date())) {
        return { outcome: 'active' };
      }
      return {
        outcome: 'escaped_era_ended',
        settledAt: this.eraEndDate.endInstant(endDate),
      };
    }

    const { matchId, collectingTeamCode } = card.paid;
    const match = run.options.importedMatchesByBblId.get(matchId);
    if (match === undefined) {
      this.skipCard(card, run, `its match ${matchId} was not imported.`);
      return undefined;
    }
    const claimingTeamEraId = await this.teamEra.resolve(
      {
        teamCode: collectingTeamCode,
        eraId: match.eraId,
        context: run.teamEras,
      },
      run.errors,
    );
    if (claimingTeamEraId === undefined) {
      this.skipCard(
        card,
        run,
        `the collecting team "${collectingTeamCode}" was not imported, or ` +
          `has no team era in the era of match ${matchId} and no ` +
          'unambiguous one to fall back to.',
      );
      return undefined;
    }
    const killerPid = this.killer.provenKillerPid({
      deaths: run.options.deathsByMatchId.get(match.matchId) ?? [],
      victimPid: card.pid,
      collectingTeamCode,
    });
    const claim: BountySettlement = {
      outcome: 'claimed',
      settledAt: match.playedAt,
      claimingTeamEraId,
      claimingMatchId: match.matchId,
    };
    if (killerPid === undefined) {
      // The events prove no killer, so any killer stored earlier is wrong.
      return { ...claim, claimingPlayerId: null };
    }
    const killerPlayerId = run.options.playerIdsByPid.get(killerPid);
    // A proven killer whose player was not found is left out of the upsert,
    // so a killer an earlier run stored is kept instead of erased.
    return killerPlayerId === undefined
      ? claim
      : { ...claim, claimingPlayerId: killerPlayerId };
  }

  private skipCard(card: BblBountyCard, run: RunContext, reason: string): void {
    run.errors.push(
      this.importResults.error({
        item: { pid: card.pid },
        message: `Skipping the bounty card for player ${card.pid}: ${reason}`,
      }),
    );
  }
}
