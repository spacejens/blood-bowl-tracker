import type { PlayerStatus } from '@blood-bowl-tracker/domain-enums';
import type {
  PlayerCharacteristicAdvancementRow,
  PlayerSkillRow,
  PositionCharacteristicsContext,
  PositionKeyword,
  UnspentSppResult,
} from '@blood-bowl-tracker/game-data';
import {
  PlayerAdvancementReadsService,
  PlayerSkillsService,
  PositionRulesSetKeywordsService,
  PositionRulesSetsService,
  UnspentSppService,
} from '@blood-bowl-tracker/game-data';
import type {
  PlayerDeepdiveCategoryCounts,
  PlayerDetail,
  PlayerHonor,
  PlayerKillEntry,
  PlayerKillerInfo,
} from '@blood-bowl-tracker/game-data-queries';
import {
  CharacteristicDisplayFormattingService,
  PlayerDeathService,
  PlayerDeepdiveCountsService,
  PlayersQueriesService,
  StarPlayersService,
  TrophyAwardsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { mockDatabaseTimeout } from '../../database-timeout-mock.test-helpers';
import { EntityComponentsService } from '../../entity-components.service';
import { nullEntityComponents } from '../../entity-components-mock.test-helpers';
import { ClockService } from '../../shared/clock.service';
import { DateRangeFormatterService } from '../../shared/date-range-formatter.service';
import { makeDateRangeFormatter } from '../../shared/date-range-formatter-mock.test-helpers';
import { EventCountLinesService } from '../../shared/event-count-lines.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { PlayerTpLinkEligibilityService } from '../../tp-links/player-tp-link-eligibility.service';
import { TpLinkLineService } from '../../tp-links/tp-link-line.service';
import { TpLinksService } from '../../tp-links/tp-links.service';
import { makeTpLinks } from '../../tp-links/tp-links-mock.test-helpers';
import { PlayerRowButtonService } from '../player-row-button.service';
import { PlayerBountySectionService } from './player-bounty-section.service';
import { PlayerDeepdiveService } from './player-deepdive.service';
import { PlayerKeywordsSectionService } from './player-keywords-section.service';
import { PlayerKillerInfoFormatterService } from './player-killer-info-formatter.service';
import { PlayerKillsSectionService } from './player-kills-section.service';
import { PlayerLastingInjuriesLineService } from './player-lasting-injuries-line.service';
import { PlayerSkillPricingService } from './player-skill-pricing.service';
import { PlayerSkillsSectionService } from './player-skills-section.service';
import { PlayerSppSectionService } from './player-spp-section.service';
import { PlayerStatusConflictReporterService } from './player-status-conflict-reporter.service';
import { PlayerStatusLineService } from './player-status-line.service';
import { UnspentSppLineService } from './unspent-spp-line.service';

/**
 * Test-only helper. Do not import from production code.
 *
 * Shared fixtures and builders for `PlayerDeepdiveService` specs, split across
 * `player-deepdive.service.spec.ts` (header, honors, category counts, SPP
 * totals, and killer/Status line), `player-deepdive-kills.service.spec.ts`
 * (the Kills section) and `player-deepdive-status.spec.ts` (the `Status:`
 * line for every stored status, and kill/status conflicts) and
 * `player-deepdive-unspent-spp.spec.ts` (the `Unspent SPP:` line) and
 * `player-deepdive-bounty.spec.ts` (the bounty line) to keep each file
 * under the repo's 1000-line spec ceiling — see `CLAUDE.md`'s "Maximum file
 * size".
 *
 * `makeService` compiles `PlayerDeepdiveService` with its pure formatting
 * collaborators passed real: the chain `PlayerKillsSectionService` →
 * `PlayerKillerInfoFormatterService` → `PlayerRowButtonService`, with
 * `NumberFormatterService` a further link under `PlayerKillsSectionService`,
 * plus the dependency-free `EventCountLinesService`,
 * `CharacteristicDisplayFormattingService`, `PlayerSkillsSectionService`,
 * `PlayerKeywordsSectionService`, `PlayerStatusLineService` (over
 * `EraEndDateService`) and
 * `PlayerLastingInjuriesLineService` (over `NumberFormatterService`), plus the
 * chain `PlayerSppSectionService` → `UnspentSppLineService` (over
 * `NumberFormatterService`), and `TpLinkLineService` and
 * `PlayerTpLinkEligibilityService`. This follows
 * `CLAUDE.md`'s "Testing services" carve-out for a pure chain inside an
 * otherwise-mocked subject: every collaborator with I/O or external state
 * (the game-data services, `DatabaseTimeoutService`,
 * `EntityComponentsService`, `ClockService` (stubbed at `TODAY`),
 * `PlayerStatusConflictReporterService`, `PlayerSkillPricingService`,
 * `PlayerBountySectionService` and `ErrorLogService`) is a mock, built fresh
 * per call.
 * `DateRangeFormatterService` is stubbed with a canned era label.
 */

export const griff = {
  id: 1,
  name: 'Griff Oberwald',
  teamName: 'Reikland Reavers',
  teamId: 11,
  teamEraId: 70,
  raceName: 'Human',
  raceId: 4,
  positionId: 4,
  positionName: 'Blitzer',
  isJourneyman: false,
  eraName: 'Season 5',
  eraId: 7,
  eraStartDate: '2020-01-01',
  eraEndDate: '2023-12-31' as string | null,
  sppTotal: null as number | null,
  sppAdjustment: null as number | null,
  unspentSpp: null as number | null,
  status: null as PlayerStatus | null,
  move: 7,
  strength: 3,
  agility: 3,
  passing: 4 as number | null,
  armour: 9,
  missNextGame: false,
  nigglingInjuryCount: 0,
  moveReductionCount: 0,
  strengthReductionCount: 0,
  agilityReductionCount: 0,
  passingReductionCount: 0,
  armourReductionCount: 0,
};

export const gougedEye = {
  teamId: 12,
  teamName: 'Gouged Eye',
  raceId: 5,
  raceName: 'Orc',
  coachId: 22,
  coachName: 'Grimly',
};

export const championsOfDeath = {
  teamId: 13,
  teamName: 'Champions of Death',
  raceId: 6,
  raceName: 'Undead',
  coachId: 23,
  coachName: 'Mortis',
};

/**
 * A `TrophyAwardsQueriesService` mock. Defaults to a player with no honors, so tests
 * about other parts of the embed are unaffected by the Honors section, which
 * is omitted entirely in that case. `count` defaults to the row count, so a
 * test only supplies it when exercising the overflow remainder.
 */
export function makeTrophyAwards(
  honors: PlayerHonor[] = [],
  count = honors.length,
): MockProxy<TrophyAwardsQueriesService> {
  const trophyAwards = mock<TrophyAwardsQueriesService>();
  trophyAwards.countByPlayer.mockResolvedValue(count);
  trophyAwards.listByPlayer.mockResolvedValue(honors);
  return trophyAwards;
}

/**
 * A `PlayerDeathService` mock. Defaults to a living player (`undefined`) with
 * no kills, so tests about other parts of the embed never see the killed Status
 * line or a Kills section.
 */
export function makePlayerDeath(
  killer?: PlayerKillerInfo,
  kills: PlayerKillEntry[] = [],
  killsTotal = kills.length,
): MockProxy<PlayerDeathService> {
  const playerDeath = mock<PlayerDeathService>();
  playerDeath.getKillerInfo.mockResolvedValue(killer);
  playerDeath.countKillsInflicted.mockResolvedValue(killsTotal);
  playerDeath.getKillsInflicted.mockResolvedValue(kills);
  return playerDeath;
}

/** The clock's "now" in every player deepdive spec unless a test overrides it. */
export const TODAY = new Date('2026-10-27T12:00:00.000Z');

/**
 * A `ClockService` mock fixed at `now`. Defaults to `TODAY`, which is after
 * `griff`'s era ended (2023-12-31).
 */
export function makeClock(now: Date = TODAY): MockProxy<ClockService> {
  const clock = mock<ClockService>();
  clock.now.mockReturnValue(now);
  return clock;
}

/**
 * An `UnspentSppService` mock. Defaults to `undefined` (the lookup found no
 * such player), so specs about other parts of the embed never see an
 * `Unspent SPP:` line.
 */
export function makeUnspentSpp(
  result: UnspentSppResult | undefined = undefined,
): MockProxy<UnspentSppService> {
  const unspentSpp = mock<UnspentSppService>();
  unspentSpp.forPlayer.mockResolvedValue(result);
  return unspentSpp;
}

/**
 * A `PlayerSkillPricingService` mock. Defaults to `false` (the era does not
 * price by kind, or there was nothing to ask about), so specs about other
 * parts of the embed never see the unknown-source marker.
 */
export function makeSkillPricing(
  pricesByKind = false,
): MockProxy<PlayerSkillPricingService> {
  const skillPricing = mock<PlayerSkillPricingService>();
  skillPricing.pricesByKind.mockResolvedValue(pricesByKind);
  return skillPricing;
}

/**
 * A `PlayerBountySectionService` mock. Defaults to no line, so specs about
 * other parts of the embed never see a bounty line.
 */
export function makeBountySection(
  line: string | undefined = undefined,
): MockProxy<PlayerBountySectionService> {
  const bountySection = mock<PlayerBountySectionService>();
  bountySection.build.mockResolvedValue(line);
  return bountySection;
}

/**
 * A `PlayerStatusConflictReporterService` mock whose `report` resolves, as
 * the real one always does.
 */
export function makeStatusConflicts(): MockProxy<PlayerStatusConflictReporterService> {
  const statusConflicts = mock<PlayerStatusConflictReporterService>();
  statusConflicts.report.mockResolvedValue(undefined);
  return statusConflicts;
}

export interface MakeServiceOptions {
  players: PlayersQueriesService;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  entityComponents?: MockProxy<EntityComponentsService>;
  trophyAwards?: MockProxy<TrophyAwardsQueriesService>;
  playerDeath?: MockProxy<PlayerDeathService>;
  deepdiveCounts?: MockProxy<PlayerDeepdiveCountsService>;
  stars?: MockProxy<StarPlayersService>;
  positionRulesSets?: MockProxy<PositionRulesSetsService>;
  dateRangeFormatter?: MockProxy<DateRangeFormatterService>;
  playerSkills?: MockProxy<PlayerSkillsService>;
  positionRulesSetKeywords?: MockProxy<PositionRulesSetKeywordsService>;
  clock?: MockProxy<ClockService>;
  statusConflicts?: MockProxy<PlayerStatusConflictReporterService>;
  errorLog?: MockProxy<ErrorLogService>;
  unspentSpp?: MockProxy<UnspentSppService>;
  skillPricing?: MockProxy<PlayerSkillPricingService>;
  advancementReads?: MockProxy<PlayerAdvancementReadsService>;
  bountySection?: MockProxy<PlayerBountySectionService>;
  tpLinks?: MockProxy<TpLinksService>;
}

/**
 * A `StarPlayersService` mock. Defaults to `undefined` — "not a star hire" —
 * so tests about other parts of the embed never see the star drill-down
 * button.
 */
function makeStars(): MockProxy<StarPlayersService> {
  const stars = mock<StarPlayersService>();
  stars.findByPlayerId.mockResolvedValue(undefined);
  return stars;
}

/**
 * A `PositionRulesSetsService` mock. Defaults to `undefined` — "no rules set
 * applies to this player's era" — so specs about other parts of the embed
 * never see a Characteristics line.
 */
export function makePositionRulesSets(
  context: PositionCharacteristicsContext | undefined = undefined,
): MockProxy<PositionRulesSetsService> {
  const positionRulesSets = mock<PositionRulesSetsService>();
  positionRulesSets.findCharacteristicsContext.mockResolvedValue(context);
  return positionRulesSets;
}

/**
 * A `PlayerSkillsService` mock. Defaults to a player with no recorded skills,
 * so specs about other parts of the embed never see a skills line.
 */
export function makePlayerSkills(
  rows: PlayerSkillRow[] = [],
): MockProxy<PlayerSkillsService> {
  const playerSkills = mock<PlayerSkillsService>();
  playerSkills.listByPlayer.mockResolvedValue(rows);
  return playerSkills;
}

/**
 * A `PlayerAdvancementReadsService` mock. Defaults to a player with no
 * characteristic increases, so specs about other parts of the embed never see
 * an increase on the Advancements line.
 */
export function makeAdvancementReads(
  rows: PlayerCharacteristicAdvancementRow[] = [],
): MockProxy<PlayerAdvancementReadsService> {
  const advancementReads = mock<PlayerAdvancementReadsService>();
  advancementReads.listCharacteristicAdvancements.mockResolvedValue(rows);
  return advancementReads;
}

/**
 * A `PositionRulesSetKeywordsService` mock. Defaults to a position with no
 * recorded keywords, so specs about other parts of the embed never see a
 * keywords line.
 */
export function makePositionRulesSetKeywords(
  rows: PositionKeyword[] = [],
): MockProxy<PositionRulesSetKeywordsService> {
  const positionRulesSetKeywords = mock<PositionRulesSetKeywordsService>();
  positionRulesSetKeywords.listByPosition.mockResolvedValue(rows);
  return positionRulesSetKeywords;
}

export async function makeService({
  players,
  databaseTimeout = mockDatabaseTimeout(),
  entityComponents = nullEntityComponents(),
  trophyAwards = makeTrophyAwards(),
  playerDeath = makePlayerDeath(),
  deepdiveCounts = makeDeepdiveCounts(),
  stars = makeStars(),
  positionRulesSets = makePositionRulesSets(),
  dateRangeFormatter = makeDateRangeFormatter(
    'Season 5 (2020-01-01 – 2023-12-31)',
  ),
  playerSkills = makePlayerSkills(),
  positionRulesSetKeywords = makePositionRulesSetKeywords(),
  clock = makeClock(),
  statusConflicts = makeStatusConflicts(),
  errorLog = mock<ErrorLogService>(),
  unspentSpp = makeUnspentSpp(),
  skillPricing = makeSkillPricing(),
  advancementReads = makeAdvancementReads(),
  bountySection = makeBountySection(),
  tpLinks = makeTpLinks(),
}: MakeServiceOptions): Promise<{
  service: PlayerDeepdiveService;
  entityComponents: MockProxy<EntityComponentsService>;
  trophyAwards: MockProxy<TrophyAwardsQueriesService>;
  playerDeath: MockProxy<PlayerDeathService>;
  deepdiveCounts: MockProxy<PlayerDeepdiveCountsService>;
  stars: MockProxy<StarPlayersService>;
  positionRulesSets: MockProxy<PositionRulesSetsService>;
  dateRangeFormatter: MockProxy<DateRangeFormatterService>;
  playerSkills: MockProxy<PlayerSkillsService>;
  positionRulesSetKeywords: MockProxy<PositionRulesSetKeywordsService>;
  clock: MockProxy<ClockService>;
  statusConflicts: MockProxy<PlayerStatusConflictReporterService>;
  errorLog: MockProxy<ErrorLogService>;
  unspentSpp: MockProxy<UnspentSppService>;
  skillPricing: MockProxy<PlayerSkillPricingService>;
  advancementReads: MockProxy<PlayerAdvancementReadsService>;
  bountySection: MockProxy<PlayerBountySectionService>;
  tpLinks: MockProxy<TpLinksService>;
}> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      PlayerDeepdiveService,
      // A pure chain, passed real end to end (see CLAUDE.md's pure-chain
      // carve-out) so the specs assert the actual rendered text and buttons.
      PlayerKillsSectionService,
      PlayerKillerInfoFormatterService,
      PlayerRowButtonService,
      // Pure and dependency-free (see CLAUDE.md's formatting-service
      // carve-out): passed real for the same reason.
      EventCountLinesService,
      NumberFormatterService,
      CharacteristicDisplayFormattingService,
      PlayerSkillsSectionService,
      PlayerKeywordsSectionService,
      PlayerStatusLineService,
      EraEndDateService,
      // Pure, over NumberFormatterService: passed real for the same reason.
      PlayerLastingInjuriesLineService,
      // A pure chain of its own: the total section and its unspent line,
      // both over NumberFormatterService.
      PlayerSppSectionService,
      UnspentSppLineService,
      // Pure and dependency-free: passed real.
      TpLinkLineService,
      { provide: PlayersQueriesService, useValue: players },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      { provide: TrophyAwardsQueriesService, useValue: trophyAwards },
      { provide: PlayerDeathService, useValue: playerDeath },
      { provide: PlayerDeepdiveCountsService, useValue: deepdiveCounts },
      { provide: StarPlayersService, useValue: stars },
      { provide: PositionRulesSetsService, useValue: positionRulesSets },
      { provide: DateRangeFormatterService, useValue: dateRangeFormatter },
      { provide: PlayerSkillsService, useValue: playerSkills },
      {
        provide: PositionRulesSetKeywordsService,
        useValue: positionRulesSetKeywords,
      },
      { provide: ClockService, useValue: clock },
      {
        provide: PlayerStatusConflictReporterService,
        useValue: statusConflicts,
      },
      { provide: ErrorLogService, useValue: errorLog },
      { provide: UnspentSppService, useValue: unspentSpp },
      { provide: PlayerSkillPricingService, useValue: skillPricing },
      { provide: PlayerAdvancementReadsService, useValue: advancementReads },
      { provide: PlayerBountySectionService, useValue: bountySection },
      { provide: TpLinksService, useValue: tpLinks },
      PlayerTpLinkEligibilityService,
    ],
  }).compile();
  return {
    service: moduleRef.get(PlayerDeepdiveService),
    entityComponents,
    trophyAwards,
    playerDeath,
    deepdiveCounts,
    stars,
    positionRulesSets,
    dateRangeFormatter,
    playerSkills,
    positionRulesSetKeywords,
    clock,
    statusConflicts,
    errorLog,
    unspentSpp,
    skillPricing,
    advancementReads,
    bountySection,
    tpLinks,
  };
}

export function makePlayers(options: {
  player?: PlayerDetail;
}): PlayersQueriesService {
  const players = mock<PlayersQueriesService>();
  players.findById.mockResolvedValue(options.player);
  return players;
}

/**
 * A `PlayerDeepdiveCountsService` mock. Defaults to all-zero counters;
 * `counts` overrides individual fields.
 */
export function makeDeepdiveCounts(
  counts?: Partial<PlayerDeepdiveCategoryCounts>,
): MockProxy<PlayerDeepdiveCountsService> {
  const deepdiveCounts = mock<PlayerDeepdiveCountsService>();
  deepdiveCounts.getDeepdiveCategoryCounts.mockResolvedValue({
    simple: [],
    casualties: { total: 0, seriousInjuries: 0, killed: 0 },
    fouls: { total: 0, seriousInjuries: 0, killed: 0 },
    ...counts,
  });
  return deepdiveCounts;
}
