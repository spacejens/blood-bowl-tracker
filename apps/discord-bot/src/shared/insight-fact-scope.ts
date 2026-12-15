import type { FactScope } from '@blood-bowl-tracker/game-data';

/**
 * The scope a fact leaf is resolved under, as the bot sees it: a `FactScope`
 * plus whether "All leagues" was chosen explicitly. `allLeagues` filters
 * nothing — queries ignore it — but it tells a drill-down button to carry
 * "all leagues" forward rather than an absent scope, which the bot would
 * otherwise narrow to the configured default league.
 */
export interface InsightFactScope extends FactScope {
  allLeagues?: true;
}
