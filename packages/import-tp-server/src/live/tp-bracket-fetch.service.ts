import type {
  ImportError,
  TpBracketMatch,
} from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type {
  TpFixture,
  TpPhaseFixtures,
  TpTournament,
  TpTournamentPhase,
} from '@blood-bowl-tracker/parse-tp';
import {
  PhaseFixturesParserService,
  TournamentParserService,
  TpMatchNameService,
} from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpFetcherService } from '@blood-bowl-tracker/scrape-tp';
import type { TpRequest } from '@blood-bowl-tracker/tp-paths';
import { TpTournamentPathsService } from '@blood-bowl-tracker/tp-paths';
import { Injectable } from '@nestjs/common';

import type { TpPlannedMatch } from '../match/tp-planned-match-upsert.service';
import { TpRequestFetchService } from './tp-request-fetch.service';

/** A tournament and every match its phase fixture lists show. */
export interface TpBracket {
  tournament: TpTournament;
  /** Every match of every phase and round, for category classification. */
  matches: TpBracketMatch[];
  /** Those of `matches` with no recorded result, for storing them as planned. */
  unplayedMatches: TpPlannedMatch[];
  /**
   * Every dated match's date, for the competition's type and date span: when
   * it was played, or when an unplayed one is scheduled.
   */
  playedDates: Date[];
  /**
   * Whether the fixture lists can be trusted to name every match: the
   * tournament has a phase, every phase's first response has a rounds list,
   * and every response has a matches list. Only then does a match missing
   * from `matches` mean TP no longer has it.
   */
  complete: boolean;
  /**
   * Whether an incomplete part of a playoff phase comes before a listed match,
   * in `(phaseOrder, round)` order. Playoff stages are told by that order, so
   * what is missing could shift them. An undrawn phase after every listed
   * match does not count.
   */
  stagesUncertain: boolean;
  /**
   * When the fetch began. A match stored since may be missing from `matches`
   * only because the lists are older.
   */
  fetchStartedAt: Date;
}

/** Options for {@link TpBracketFetchService.fetchBracket}. */
export interface FetchBracketOptions {
  /** The tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /** Where a fetch or parse failure is recorded. */
  errors: ImportError[];
  /** The session to fetch through; a fresh one is started when omitted. */
  session?: TpFetchSession;
}

/** One phase's fetch within a bracket fetch. */
interface FetchPhaseOptions {
  session: TpFetchSession;
  phaseId: number;
  tournamentSlug: string;
  errors: ImportError[];
}

/** One response of a phase fetch, and the round it lists. */
interface PhasePage {
  /** Undefined when a phase's first response names no current round. */
  round: number | undefined;
  content: TpPhaseFixtures;
}

/** A phase's responses: its first one, then one for each other round. */
type PhasePages = [PhasePage, ...PhasePage[]];

/** A place in the bracket's `(phaseOrder, round)` order. */
type BracketPosition = Pick<TpBracketMatch, 'phaseOrder' | 'round'>;

/** One request of a bracket fetch, and how to read its response. */
interface FetchParsedOptions<T> {
  session: TpFetchSession;
  request: TpRequest;
  /** What the request is for, as named in an error message (e.g. `TP tournament s30`). */
  what: string;
  parse: (content: unknown) => T;
  tournamentSlug: string;
  errors: ImportError[];
}

@Injectable()
export class TpBracketFetchService {
  constructor(
    private readonly requestFetch: TpRequestFetchService,
    private readonly fetcher: TpFetcherService,
    private readonly tournamentPaths: TpTournamentPathsService,
    private readonly tournamentParser: TournamentParserService,
    private readonly phaseParser: PhaseFixturesParserService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
    private readonly matchNames: TpMatchNameService,
  ) {}

  /**
   * Fetch a tournament and every round of every phase's fixture list, the
   * way TP's own scores page does: a phase response lists only its current
   * round, so each other round is requested by number. Each fixture becomes
   * a bracket match placed at its phase's order. Any request that fails or
   * does not parse records one ImportError and yields undefined: a partial
   * bracket could silently misclassify a playoff match. A TP block
   * (`TpBlockedError`) is rethrown instead, so the whole import stops rather
   * than carrying on against a TP that refuses every request. A response that
   * parses but lacks its rounds or matches list keeps the bracket but leaves
   * it not `complete`. That, or a playoff round or phase yielding no fixtures,
   * makes it `stagesUncertain` when it could shift the playoff stages of the
   * matches listed.
   */
  async fetchBracket({
    tournamentSlug,
    errors,
    session,
  }: FetchBracketOptions): Promise<TpBracket | undefined> {
    const fetchStartedAt = new Date();
    const visit = session ?? this.fetcher.createSession();
    const tournament = await this.fetchParsed({
      session: visit,
      request: this.tournamentPaths.request(
        this.requestFetch.baseUrls(),
        tournamentSlug,
        'scores',
      ),
      what: `TP tournament ${tournamentSlug}`,
      parse: (content) => this.tournamentParser.parse(content),
      tournamentSlug,
      errors,
    });
    if (tournament === undefined) {
      return undefined;
    }
    const listed = new Map<
      string,
      { fixture: TpFixture; phase: TpTournamentPhase }
    >();
    let complete = tournament.phases.length > 0;
    const incompleteParts: BracketPosition[] = [];
    for (const phase of tournament.phases) {
      const pages = await this.fetchPhase({
        session: visit,
        phaseId: phase.id,
        tournamentSlug,
        errors,
      });
      if (pages === undefined) {
        return undefined;
      }
      complete &&=
        pages[0].content.roundsListed &&
        pages.every(({ content }) => content.matchesListed);
      incompleteParts.push(...this.incompleteParts(phase.order, pages));
      for (const fixture of pages.flatMap(({ content }) => content.fixtures)) {
        listed.set(fixture.id, { fixture, phase });
      }
    }
    const entries = listed.values().toArray();
    const matches = entries.map(({ fixture, phase }) => ({
      id: fixture.id,
      phaseOrder: phase.order,
      round: fixture.round,
      homeTeamTpId: fixture.homeTeamTpId,
      awayTeamTpId: fixture.awayTeamTpId,
      winner: fixture.winner,
    }));
    return {
      tournament,
      matches,
      unplayedMatches: entries
        .filter(({ fixture }) => fixture.winner === undefined)
        .map(({ fixture, phase }) => ({
          id: fixture.id,
          name: this.matchNames.matchName({
            roundName: phase.roundName,
            round: fixture.round,
          }),
          phaseOrder: phase.order,
          homeTeamTpId: fixture.homeTeamTpId,
          awayTeamTpId: fixture.awayTeamTpId,
          ...(fixture.scheduledDate !== undefined && {
            scheduledDate: fixture.scheduledDate,
          }),
        })),
      playedDates: entries.flatMap(
        ({ fixture }) => fixture.playedDate ?? fixture.scheduledDate ?? [],
      ),
      complete,
      stagesUncertain: incompleteParts.some((part) =>
        matches.some((match) => this.precedes(part, match)),
      ),
      fetchStartedAt,
    };
  }

  /**
   * Where a playoff phase's fixtures may be missing: each round whose response
   * has no matches list or no fixtures, and the phase's start when its rounds
   * are unknown, it yields no fixtures at all, or a response without a matches
   * list names no round. The main phase has no playoff stage.
   */
  private incompleteParts(
    phaseOrder: number,
    pages: PhasePages,
  ): BracketPosition[] {
    if (phaseOrder <= 1) {
      return [];
    }
    const phaseStart = Number.NEGATIVE_INFINITY;
    const rounds = pages
      .filter(
        ({ round, content }) =>
          !content.matchesListed ||
          (round !== undefined && content.fixtures.length === 0),
      )
      .map(({ round }) => round ?? phaseStart);
    if (
      !pages[0].content.roundsListed ||
      pages.every(({ content }) => content.fixtures.length === 0)
    ) {
      rounds.push(phaseStart);
    }
    return rounds.map((round) => ({ phaseOrder, round }));
  }

  private precedes(a: BracketPosition, b: BracketPosition): boolean {
    return (
      a.phaseOrder < b.phaseOrder ||
      (a.phaseOrder === b.phaseOrder && a.round < b.round)
    );
  }

  /** Every round's fixture list of one phase. */
  private async fetchPhase({
    session,
    phaseId,
    tournamentSlug,
    errors,
  }: FetchPhaseOptions): Promise<PhasePages | undefined> {
    const baseUrls = this.requestFetch.baseUrls();
    const parse = (content: unknown) => this.phaseParser.parse(content);
    const first = await this.fetchParsed({
      session,
      request: this.tournamentPaths.phaseRequest(
        baseUrls,
        tournamentSlug,
        phaseId,
      ),
      what: `TP phase ${phaseId} of tournament ${tournamentSlug}`,
      parse,
      tournamentSlug,
      errors,
    });
    if (first === undefined) {
      return undefined;
    }
    const pages: PhasePages = [{ round: first.currentRound, content: first }];
    for (const round of first.roundNumbers) {
      if (round === first.currentRound) {
        continue;
      }
      const page = await this.fetchParsed({
        session,
        request: this.tournamentPaths.phaseRoundRequest(
          baseUrls,
          tournamentSlug,
          { phaseId, roundNumber: round },
        ),
        what: `TP round ${round} of phase ${phaseId} of tournament ${tournamentSlug}`,
        parse,
        tournamentSlug,
        errors,
      });
      if (page === undefined) {
        return undefined;
      }
      pages.push({ round, content: page });
    }
    return pages;
  }

  private async fetchParsed<T>({
    session,
    request,
    what,
    parse,
    tournamentSlug,
    errors,
  }: FetchParsedOptions<T>): Promise<T | undefined> {
    const item = { tournamentSlug, path: request.path };
    const fetched = await this.requestFetch.fetch({
      request,
      what,
      item,
      errors,
      session,
    });
    if (fetched === undefined) {
      return undefined;
    }
    try {
      return parse(fetched.content);
    } catch (error) {
      errors.push(
        this.importResults.error({
          item,
          message: `Could not parse ${what}: ${this.recorder.messageOf(error)}`,
        }),
      );
      return undefined;
    }
  }
}
