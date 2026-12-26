import type { SlashCommandDefinition } from '@blood-bowl-tracker/discord-client';
import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import { MATCH_CATEGORIES } from '@blood-bowl-tracker/domain-enums';
import { CompetitionsService } from '@blood-bowl-tracker/game-data';
import {
  CompetitionsQueriesService,
  ErasQueriesService,
  LeaguesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type {
  ApplicationCommandOptionData,
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';

import {
  INSIGHTS_BUTTON_COMPETITION_NOT_FOUND_MESSAGE,
  INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE,
  INSIGHTS_BUTTON_LEAGUE_NOT_FOUND_MESSAGE,
  INSIGHTS_CATEGORY_UNSUPPORTED_FOR_COMPETITION_MESSAGE,
  INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE,
  INSIGHTS_CATEGORY_UNSUPPORTED_FOR_LEAGUE_MESSAGE,
  INSIGHTS_CATEGORY_UNSUPPORTED_FOR_MATCH_CATEGORY_MESSAGE,
  INSIGHTS_COMPETITION_NOT_FOUND_MESSAGE,
  INSIGHTS_ERA_NOT_FOUND_MESSAGE,
  INSIGHTS_LEAGUE_NOT_FOUND_MESSAGE,
  INSIGHTS_SCOPE_CONFLICT_MESSAGE,
  INSIGHTS_UNMATCHED_CATEGORY_MESSAGE,
} from '../error-messages';
import { DefaultLeagueService } from '../insights/default-league.service';
import { FACT_TREE } from '../insights/fact-tree.token';
import type { FactLeaf, FactNode } from '../insights/fact-tree.types';
import { FactTreeNavigationService } from '../insights/fact-tree-navigation.service';
import { MatchCategoryLabelService } from '../insights/facts/match-category-label.service';
import { ToplistHeadingService } from '../insights/toplist-heading.service';
import type { DateButtonScopeToken } from '../shared/date-button-id.service';
import { DateRangeFormatterService } from '../shared/date-range-formatter.service';
import type { InsightFactScope } from '../shared/insight-fact-scope';
import { AutocompleteChoiceLabelService } from './autocomplete-choice-label.service';
import { SlashCommandRegistryService } from './slash-command-registry.service';

const MAX_AUTOCOMPLETE_CHOICES = 25;

/**
 * The `league` option value for "every league". Never a real league id,
 * which is always numeric, so it cannot collide with one.
 */
export const ALL_LEAGUES_CHOICE_VALUE = 'all';

/** The label of that choice, and of a reply that has no scope. */
export const ALL_LEAGUES_LABEL = 'All leagues';

/**
 * The single league/era/competition/match category resolved for the current
 * request, if any. An era and a competition carry their own span too: the
 * embed title dates them, so the scope's resolution is what puts the dates in
 * hand. A league has no date columns of its own, and a match category
 * is a fixed enum value, so neither carries dates.
 */
export interface ResolvedScope {
  league?: { id: number; name: string };
  era?: { id: number; name: string; startDate: string; endDate: string | null };
  competition?: {
    id: number;
    name: string;
    startDate: string | null;
    endDate: string | null;
  };
  matchCategory?: { value: MatchCategory; label: string };
  /**
   * "All leagues" was chosen explicitly: no filter, and the default league
   * is not applied. Carried to drill-down buttons so they keep it.
   */
  allLeagues?: true;
  /**
   * The league is the configured default, applied because no scope was
   * chosen, rather than one the user picked.
   */
  leagueIsDefault?: true;
}

@Injectable()
export class InsightsCommandService implements OnModuleInit {
  constructor(
    private readonly leaguesQueries: LeaguesQueriesService,
    private readonly erasQueries: ErasQueriesService,
    private readonly competitions: CompetitionsService,
    private readonly competitionsQueries: CompetitionsQueriesService,
    @Inject(FACT_TREE) private readonly factTree: FactNode,
    private readonly registry: SlashCommandRegistryService,
    private readonly factTreeNavigation: FactTreeNavigationService,
    private readonly categoryLabel: MatchCategoryLabelService,
    private readonly dateRangeFormatter: DateRangeFormatterService,
    private readonly choiceLabels: AutocompleteChoiceLabelService,
    private readonly defaultLeague: DefaultLeagueService,
    private readonly toplistHeading: ToplistHeadingService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'insights',
      description: 'Share an insight drawn from the recorded game data',
      options: [
        {
          name: 'category',
          description: 'Pick a category or specific insight (optional)',
          type: ApplicationCommandOptionType.String,
          autocomplete: true,
        },
        ...this.buildScopeOptions(),
      ],
      execute: (interaction) => this.execute(interaction),
      autocomplete: (interaction) => this.autocomplete(interaction),
    };
  }

  /**
   * The four scope options shared by every command that can be narrowed to a
   * single league, era, competition or match category. Shared so other
   * commands (e.g. `/onthisdate`) scope identically by construction, rather
   * than by convention.
   */
  buildScopeOptions(): ApplicationCommandOptionData[] {
    return [
      {
        name: 'league',
        description: 'Scope the insight to a single league (optional)',
        type: ApplicationCommandOptionType.String,
        autocomplete: true,
      },
      {
        name: 'era',
        description: 'Scope the insight to a single era (optional)',
        type: ApplicationCommandOptionType.String,
        autocomplete: true,
      },
      {
        name: 'competition',
        description: 'Scope the insight to a single competition (optional)',
        type: ApplicationCommandOptionType.String,
        autocomplete: true,
      },
      {
        name: 'match-category',
        description: 'Scope the insight to a single match category (optional)',
        type: ApplicationCommandOptionType.String,
        // Static choices rather than autocomplete: MATCH_CATEGORIES is a
        // fixed six-value enum, so Discord can present the whole list and
        // only ever sends one of these values back.
        choices: MATCH_CATEGORIES.map((category) => ({
          name: this.categoryLabel.label(category),
          value: category,
        })),
      },
    ];
  }

  /**
   * Resolves the shared league/era/competition/match-category options from a
   * slash-command interaction: at most one may be given, and a given option
   * must name something that exists. Separate from `execute()` so other
   * commands can reuse the exact same scoping rules and not-found messages.
   * With none given, the configured default league applies, when it resolves.
   */
  async resolveScopeOptions(
    interaction: ChatInputCommandInteraction,
  ): Promise<
    { kind: 'ok'; resolved: ResolvedScope } | { kind: 'error'; message: string }
  > {
    const leagueOption = interaction.options.getString('league');
    const eraOption = interaction.options.getString('era');
    const competitionOption = interaction.options.getString('competition');
    const matchCategoryOption = interaction.options.getString('match-category');

    const givenCount = [
      leagueOption,
      eraOption,
      competitionOption,
      matchCategoryOption,
    ].filter((option) => option !== null).length;
    if (givenCount > 1) {
      return { kind: 'error', message: INSIGHTS_SCOPE_CONFLICT_MESSAGE };
    }
    if (givenCount === 0) {
      return { kind: 'ok', resolved: await this.defaultScope() };
    }
    if (leagueOption === ALL_LEAGUES_CHOICE_VALUE) {
      return { kind: 'ok', resolved: { allLeagues: true } };
    }

    const leagueResult = await this.resolveScopeOption(leagueOption, (id) =>
      this.leaguesQueries.findById(id),
    );
    if (leagueResult.kind === 'notFound') {
      return { kind: 'error', message: INSIGHTS_LEAGUE_NOT_FOUND_MESSAGE };
    }
    const eraResult = await this.resolveScopeOption(eraOption, (id) =>
      this.erasQueries.findById(id),
    );
    if (eraResult.kind === 'notFound') {
      return { kind: 'error', message: INSIGHTS_ERA_NOT_FOUND_MESSAGE };
    }
    const competitionResult = await this.resolveScopeOption(
      competitionOption,
      (id) => this.competitions.findById(id),
    );
    if (competitionResult.kind === 'notFound') {
      return {
        kind: 'error',
        message: INSIGHTS_COMPETITION_NOT_FOUND_MESSAGE,
      };
    }

    const matchCategory = this.resolveMatchCategory(matchCategoryOption);
    return {
      kind: 'ok',
      resolved: {
        ...(leagueResult.kind === 'found' && { league: leagueResult.value }),
        ...(eraResult.kind === 'found' && { era: eraResult.value }),
        ...(competitionResult.kind === 'found' && {
          competition: competitionResult.value,
        }),
        ...(matchCategory !== undefined && { matchCategory }),
      },
    };
  }

  /**
   * Resolves a scope that arrived as a bare id rather than as slash-command
   * options — the scope a drill-down button carried in its customId. Returns
   * the same result shape `resolveScopeOptions` does, so both entry points
   * feed the same reply path.
   *
   * A not-found result is genuinely reachable: the scoped entity can be
   * deleted between the toplist being posted and someone clicking one of its
   * buttons.
   */
  async resolveScopeById(
    token: DateButtonScopeToken | undefined,
  ): Promise<
    { kind: 'ok'; resolved: ResolvedScope } | { kind: 'error'; message: string }
  > {
    if (token === undefined) {
      // No scope segment: either nothing was chosen, or the button predates
      // scope tokens. Both resolve like a fresh unscoped command.
      return { kind: 'ok', resolved: await this.defaultScope() };
    }
    if (token.kind === 'all') {
      return { kind: 'ok', resolved: { allLeagues: true } };
    }
    if (token.kind === 'matchCategory') {
      // No lookup that can fail: a match category is a fixed enum value, not
      // a stored row, so there is no not-found message for this branch.
      return {
        kind: 'ok',
        resolved: {
          matchCategory: {
            value: token.value,
            label: this.categoryLabel.label(token.value),
          },
        },
      };
    }
    if (token.kind === 'league') {
      const league = await this.leaguesQueries.findById(token.id);
      return league === undefined
        ? { kind: 'error', message: INSIGHTS_BUTTON_LEAGUE_NOT_FOUND_MESSAGE }
        : { kind: 'ok', resolved: { league } };
    }
    if (token.kind === 'era') {
      const era = await this.erasQueries.findById(token.id);
      return era === undefined
        ? { kind: 'error', message: INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE }
        : { kind: 'ok', resolved: { era } };
    }
    const competition = await this.competitions.findById(token.id);
    return competition === undefined
      ? {
          kind: 'error',
          message: INSIGHTS_BUTTON_COMPETITION_NOT_FOUND_MESSAGE,
        }
      : { kind: 'ok', resolved: { competition } };
  }

  async execute(
    interaction: ChatInputCommandInteraction,
  ): Promise<string | InteractionReplyOptions> {
    const scopeResult = await this.resolveScopeOptions(interaction);
    if (scopeResult.kind === 'error') {
      return scopeResult.message;
    }

    const category = interaction.options.getString('category');
    if (!category) {
      return this.resolveRandomFact(scopeResult.resolved);
    }

    return this.resolveCategory(category, scopeResult.resolved);
  }

  /**
   * Resolve one specific fact-tree path under an already-resolved scope.
   */
  async resolveCategory(
    category: string,
    resolved: ResolvedScope = {},
  ): Promise<string | InteractionReplyOptions> {
    const node = this.factTreeNavigation.resolvePath(this.factTree, category);
    if (node === undefined) {
      return INSIGHTS_UNMATCHED_CATEGORY_MESSAGE;
    }

    let leaves = this.factTreeNavigation.collectLeaves(node);
    if (resolved.league) {
      const leagueLeaves = leaves.filter((leaf) => leaf.supportsLeague);
      if (leagueLeaves.length === 0) {
        // A default league the user never asked for must not break a
        // category that cannot be league-scoped: run it across all leagues.
        return resolved.leagueIsDefault
          ? this.resolveLeaf(leaves, { allLeagues: true })
          : INSIGHTS_CATEGORY_UNSUPPORTED_FOR_LEAGUE_MESSAGE;
      }
      leaves = leagueLeaves;
    }
    if (resolved.era) {
      leaves = leaves.filter((leaf) => leaf.supportsEra);
      if (leaves.length === 0) {
        return INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE;
      }
    }
    if (resolved.competition) {
      leaves = leaves.filter((leaf) => leaf.supportsCompetition);
      if (leaves.length === 0) {
        return INSIGHTS_CATEGORY_UNSUPPORTED_FOR_COMPETITION_MESSAGE;
      }
    }
    if (resolved.matchCategory) {
      leaves = leaves.filter((leaf) => leaf.supportsMatchCategory);
      if (leaves.length === 0) {
        return INSIGHTS_CATEGORY_UNSUPPORTED_FOR_MATCH_CATEGORY_MESSAGE;
      }
    }

    return this.resolveLeaf(leaves, resolved);
  }

  async resolveRandomFact(
    resolved: ResolvedScope = {},
  ): Promise<string | InteractionReplyOptions> {
    let leaves = this.factTreeNavigation.collectLeaves(this.factTree);
    if (resolved.league) {
      leaves = leaves.filter((leaf) => leaf.supportsLeague);
    }
    if (resolved.era) {
      leaves = leaves.filter((leaf) => leaf.supportsEra);
    }
    if (resolved.competition) {
      leaves = leaves.filter((leaf) => leaf.supportsCompetition);
    }
    if (resolved.matchCategory) {
      leaves = leaves.filter((leaf) => leaf.supportsMatchCategory);
    }
    return this.resolveLeaf(leaves, resolved);
  }

  /**
   * The scope a request that chose none gets: the configured default league
   * when it resolves, otherwise no scope at all (every league).
   */
  private async defaultScope(): Promise<ResolvedScope> {
    const league = await this.defaultLeague.resolve();
    return league === undefined ? {} : { league, leagueIsDefault: true };
  }

  /**
   * A league, era or competition named by a slash-command option: absent when
   * the option was not given, `notFound` when it was given but names nothing.
   * Generic over the row the lookup returns, so each caller's own shape —
   * including an era's or competition's date columns — reaches the resolved
   * scope unnarrowed.
   */
  private async resolveScopeOption<T extends { id: number; name: string }>(
    option: string | null,
    findById: (id: number) => Promise<T | undefined>,
  ): Promise<
    { kind: 'absent' } | { kind: 'found'; value: T } | { kind: 'notFound' }
  > {
    if (option === null) {
      return { kind: 'absent' };
    }
    const id = Number(option);
    const found = Number.isInteger(id) ? await findById(id) : undefined;
    return found ? { kind: 'found', value: found } : { kind: 'notFound' };
  }

  /**
   * The match category named by the `match-category` option. Discord's static
   * choices only ever deliver one of `MATCH_CATEGORIES`, so there is no lookup
   * that can fail and no "not found" message; anything else is treated exactly
   * like an absent option.
   */
  private resolveMatchCategory(
    option: string | null,
  ): { value: MatchCategory; label: string } | undefined {
    const value = MATCH_CATEGORIES.find((category) => category === option);
    return value === undefined
      ? undefined
      : { value, label: this.categoryLabel.label(value) };
  }

  /**
   * Pick one of the candidate leaves at random and render it, naming the
   * scope in the embed title when the leaf is scope-aware: as a phrase after
   * a toplist's headline, as a suffix on any other fact's title.
   */
  private async resolveLeaf(
    leaves: FactLeaf[],
    resolved: ResolvedScope,
  ): Promise<string | InteractionReplyOptions> {
    const picked = this.pickRandom(leaves);
    const reply = await picked.resolve(this.toFactScope(resolved));
    const scopeAware =
      picked.supportsLeague ||
      picked.supportsEra ||
      picked.supportsCompetition ||
      picked.supportsMatchCategory;
    if (picked.toplist !== undefined) {
      return this.toplistHeading.apply(
        reply,
        picked.toplist,
        scopeAware ? this.buildScopePhrase(resolved) : undefined,
      );
    }
    return scopeAware ? this.applyScopeSuffix(reply, resolved) : reply;
  }

  /** The `InsightFactScope` a resolved scope corresponds to, for fact leaves. */
  toFactScope(resolved: ResolvedScope): InsightFactScope {
    const { league, era, competition, matchCategory, allLeagues } = resolved;
    return {
      ...(league !== undefined && { leagueId: league.id }),
      ...(era !== undefined && { eraId: era.id }),
      ...(competition !== undefined && { competitionId: competition.id }),
      ...(matchCategory !== undefined && { category: matchCategory.value }),
      ...(allLeagues !== undefined && { allLeagues }),
    };
  }

  /**
   * Suffixes a non-toplist reply's embed title with whichever scope was
   * resolved, or `'All leagues'` when none was (a configured default league
   * arrives here as a resolved league, so it is named instead). An era and a
   * competition are dated as well as named, so a reader can tell at a glance
   * whether the scope they are looking at is finished or still running. A
   * league carries no date columns of its own and a match category is a fixed
   * enum value, so both stay bare names.
   */
  applyScopeSuffix(
    reply: string | InteractionReplyOptions,
    resolved: ResolvedScope,
  ): string | InteractionReplyOptions {
    return this.applyTitleSuffix(reply, this.buildScopeLabel(resolved));
  }

  /**
   * The scope as a phrase that reads on from a toplist headline, e.g.
   * `in BB2020 (2020-01-01 – present)` or `across all leagues`.
   */
  private buildScopePhrase(resolved: ResolvedScope): string {
    if (resolved.matchCategory !== undefined) {
      return `in ${resolved.matchCategory.label} matches`;
    }
    const isNarrowed =
      resolved.league !== undefined ||
      resolved.era !== undefined ||
      resolved.competition !== undefined;
    return isNarrowed
      ? `in ${this.buildScopeLabel(resolved)}`
      : 'across all leagues';
  }

  /**
   * The scope label, in the same league → era → competition → match category
   * precedence `ResolvedScope` is resolved with (only one is ever set, but the
   * order is kept explicit).
   */
  private buildScopeLabel(resolved: ResolvedScope): string {
    if (resolved.league !== undefined) {
      return resolved.league.name;
    }
    if (resolved.era !== undefined) {
      return this.buildDatedLabel(resolved.era);
    }
    if (resolved.competition !== undefined) {
      return this.buildDatedLabel(resolved.competition);
    }
    return resolved.matchCategory?.label ?? ALL_LEAGUES_LABEL;
  }

  private buildDatedLabel(scope: {
    name: string;
    startDate: string | null;
    endDate: string | null;
  }): string {
    return this.dateRangeFormatter.formatNamed(
      scope.name,
      scope.startDate,
      scope.endDate,
    );
  }

  private applyTitleSuffix(
    reply: string | InteractionReplyOptions,
    suffix: string,
  ): string | InteractionReplyOptions {
    if (typeof reply === 'string') {
      return reply;
    }
    const embeds = reply.embeds;
    if (!embeds || embeds.length === 0) {
      return reply;
    }
    return {
      ...reply,
      embeds: embeds.map((embed, index) => {
        const title = (embed as { title?: string }).title;
        return index === 0 && title
          ? { ...embed, title: `${title} — ${suffix}` }
          : embed;
      }),
    };
  }

  async autocomplete(
    interaction: AutocompleteInteraction,
  ): Promise<{ name: string; value: string }[]> {
    const scopeChoices = await this.autocompleteScopeOption(interaction);
    if (scopeChoices !== undefined) {
      return scopeChoices;
    }
    const focused = interaction.options.getFocused(true);
    return this.factTreeNavigation
      .nextSegmentCompletions(this.factTree, focused.value)
      .slice(0, MAX_AUTOCOMPLETE_CHOICES)
      .map((path) => ({ name: path, value: path }));
  }

  /**
   * Autocomplete for the shared league/era/competition scope options, or
   * `undefined` when the focused option is not one of them (the fact category
   * path, or a command-specific option like `/onthisdate`'s free-text date).
   */
  async autocompleteScopeOption(
    interaction: AutocompleteInteraction,
  ): Promise<{ name: string; value: string }[] | undefined> {
    const focused = interaction.options.getFocused(true);
    if (focused.name === 'league') {
      // Offered whether or not a default league is configured, so the option
      // behaves the same everywhere; matched against the typed prefix the
      // same case-insensitive way league names are.
      const allLeagues = ALL_LEAGUES_LABEL.toLowerCase().startsWith(
        focused.value.toLowerCase(),
      )
        ? [{ name: ALL_LEAGUES_LABEL, value: ALL_LEAGUES_CHOICE_VALUE }]
        : [];
      const leagues = await this.leaguesQueries.searchByNamePrefix(
        focused.value,
        MAX_AUTOCOMPLETE_CHOICES - allLeagues.length,
      );
      return [
        ...allLeagues,
        ...leagues.map((row) => ({ name: row.name, value: String(row.id) })),
      ];
    }
    if (focused.name === 'era') {
      const eras = await this.erasQueries.searchByNamePrefix(
        focused.value,
        MAX_AUTOCOMPLETE_CHOICES,
      );
      return this.choiceLabels.datedScopeChoices(eras);
    }
    if (focused.name === 'competition') {
      const competitions = await this.competitionsQueries.searchByNamePrefix(
        focused.value,
        MAX_AUTOCOMPLETE_CHOICES,
      );
      return this.choiceLabels.datedScopeChoices(competitions);
    }
    return undefined;
  }

  private pickRandom(leaves: FactLeaf[]): FactLeaf {
    const picked = leaves.at(Math.floor(Math.random() * leaves.length));
    if (picked === undefined) {
      throw new Error('No fact supports the requested scope');
    }
    return picked;
  }
}
