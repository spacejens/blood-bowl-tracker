/**
 * The user-facing error and status messages of the bot's commands and
 * insights, as named constants. Each is used in exactly one place in
 * production code and no two share a text (`error-messages.spec.ts` checks
 * both), so a message a user reports seeing can be searched for here, and its
 * name then leads to the one place that sends it. Text is
 * deliberately lighthearted and in-universe (Blood Bowl flavor), never a
 * technical description of the underlying failure, except in the sections
 * marked as maintainer or administrator tooling.
 */

// --- Coaches list (insights/facts/coaches-list.service.ts) ---
export const COACHES_LIST_TIMEOUT_MESSAGE =
  'The doorman is still checking coaching licences one by one.';
export const COACHES_LIST_NO_DATA_MESSAGE =
  'Every dugout stands empty, without a coach in sight.';

// --- Eras list (insights/facts/eras-list.service.ts) ---
export const ERAS_LIST_TIMEOUT_MESSAGE =
  'The historian is still leafing through the record books.';
export const ERAS_LIST_NO_DATA_MESSAGE = 'The commentators are clearly drunk.';

// --- Trophies list (insights/facts/trophies-list.service.ts) ---
export const TROPHIES_LIST_TIMEOUT_MESSAGE =
  'The curator is still cataloguing every cup in the cabinet.';
export const TROPHIES_LIST_NO_DATA_MESSAGE = 'The trophy cabinet is bare.';

// --- Star players list (insights/facts/star-players-list.service.ts) ---
export const STAR_PLAYERS_LIST_TIMEOUT_MESSAGE =
  'The seer is still scrying for star player rumors.';
export const STAR_PLAYERS_LIST_NO_DATA_MESSAGE =
  'No star players have been catalogued yet.';

// --- On this date (insights/facts/on-this-date.service.ts) ---
export const ON_THIS_DATE_TIMEOUT_MESSAGE =
  'The archivist is still digging this day out of the old match reports.';
export const ON_THIS_DATE_NO_MATCHES_MESSAGE =
  'Not a single boot has ever touched the pitch on this date.';
export const ON_THIS_DATE_NO_EVENTS_MESSAGE =
  'Matches were played, but nothing happened worth putting in the paper.';

// --- On this date command (slash-commands/on-this-date-command.service.ts) ---
export const ON_THIS_DATE_INVALID_DATE_MESSAGE =
  "The scoreboard scribe can't find that day on any calendar - give it as MM-DD, like 02-29.";
export const ON_THIS_DATE_BUTTON_INVALID_MESSAGE =
  'The ink on that button has run, and nobody can read which day it was for.';

// --- Date toplist (insights/facts/date-toplist.service.ts) ---
export const DATE_TOPLIST_TIMEOUT_MESSAGE =
  'The groundskeeper is still counting bootprints, one day at a time.';
export const DATE_TOPLIST_NO_DATA_MESSAGE =
  'No date on the calendar has ever seen a match.';

// --- Star player toplist (insights/facts/star-player-toplist.service.ts) ---
export const STAR_PLAYER_TOPLIST_TIMEOUT_MESSAGE =
  'The agents are still arguing over whose star has signed the most contracts.';
export const STAR_PLAYER_TOPLIST_NO_DATA_MESSAGE =
  'Not one star has been talked into taking the field for anybody yet.';
export const STAR_PLAYER_DISTINCT_TEAMS_TOPLIST_TIMEOUT_MESSAGE =
  'The agents are still counting how many front offices have taken a chance on the biggest names.';
export const STAR_PLAYER_DISTINCT_TEAMS_TOPLIST_NO_DATA_MESSAGE =
  'Not one star has convinced a second team to give them a contract yet.';

// --- Competition groups list (insights/facts/competition-groups-list.service.ts) ---
export const COMPETITION_GROUPS_LIST_TIMEOUT_MESSAGE =
  'The fixture secretary is still leafing through every calendar in the cabinet.';
export const COMPETITION_GROUPS_LIST_NO_DATA_MESSAGE =
  'Not a single recurring fixture has been pencilled in yet.';

// --- Stats summary (insights/facts/stats-summary.service.ts) ---
export const STATS_SUMMARY_ALL_TIME_TIMEOUT_MESSAGE =
  'The statistician fainted before finishing the tally.';
export const STATS_SUMMARY_ERA_TIMEOUT_MESSAGE =
  'The librarian got lost somewhere in the archives.';
export const STATS_SUMMARY_COMPETITION_NOT_FOUND_MESSAGE =
  "The league secretary can't find that competition anywhere in the standings.";
export const STATS_SUMMARY_COMPETITION_TIMEOUT_MESSAGE =
  'The scorekeeper dropped the clipboard mid-count.';
export const STATS_SUMMARY_LEAGUE_TIMEOUT_MESSAGE =
  'The commissioner is still auditing the whole league.';

// --- Toplists (insights/facts/*-toplist.service.ts) ---
export const PLAYER_TOPLIST_TIMEOUT_MESSAGE =
  'The players are still trudging back from the locker room.';
export const PLAYER_TOPLIST_NO_DATA_MESSAGE =
  'No player has stepped onto the pitch yet.';
export const TEAM_TOPLIST_TIMEOUT_MESSAGE =
  'The teams are stuck in the tunnel and running late.';
export const TEAM_TOPLIST_NO_DATA_MESSAGE = 'No team has taken the field yet.';
export const COACH_TOPLIST_TIMEOUT_MESSAGE =
  'The coaches are still bickering on the sideline.';
export const COACH_TOPLIST_NO_DATA_MESSAGE =
  'The referee has ejected the coaches from the stadium.';
export const PLAYER_BOUNTY_TOPLIST_TIMEOUT_MESSAGE =
  'The bounty office is still matching names to the wanted posters.';
export const PLAYER_BOUNTY_TOPLIST_NO_DATA_MESSAGE =
  'There is not a single wanted poster on the wall.';
export const PLAYER_SPP_IN_MATCH_TOPLIST_TIMEOUT_MESSAGE =
  'The scouts are still arguing over who had the best afternoon of their life.';
export const PLAYER_SPP_IN_MATCH_TOPLIST_NO_DATA_MESSAGE =
  'No player has ever had an afternoon worth writing home about.';
export const TEAM_COUNT_TOPLIST_TIMEOUT_MESSAGE =
  'The league clerk is still ticking teams off the attendance sheets.';
export const TEAM_COUNT_TOPLIST_NO_DATA_MESSAGE =
  "There is not one team name in the league clerk's book.";
export const TEAM_AVERAGE_TOPLIST_TIMEOUT_MESSAGE =
  "The abacus goblin is still dividing every team's tally by its matches.";
export const TEAM_AVERAGE_TOPLIST_NO_DATA_MESSAGE =
  'No team has played enough matches for the abacus goblin to bother.';
export const EXPENSIVE_MISTAKES_TOTAL_TOPLIST_TIMEOUT_MESSAGE =
  'The accountants are still adding up what every team has frittered away.';
export const EXPENSIVE_MISTAKES_TOTAL_TOPLIST_NO_DATA_MESSAGE =
  'Every treasury is accounted for, down to the last gold piece.';
export const EXPENSIVE_MISTAKES_BIGGEST_TOPLIST_TIMEOUT_MESSAGE =
  'The auditors are still arguing over which blunder cost the most.';
export const EXPENSIVE_MISTAKES_BIGGEST_TOPLIST_NO_DATA_MESSAGE =
  'Nobody has made a blunder worth auditing yet.';
export const TEAM_BOUNTY_TOPLIST_TIMEOUT_MESSAGE =
  'The bounty office is still working out which team owes what.';
export const TEAM_BOUNTY_TOPLIST_NO_DATA_MESSAGE =
  'No team has any gold riding on a bounty.';
export const TEAM_SPP_IN_MATCH_TOPLIST_TIMEOUT_MESSAGE =
  "The scouts are still comparing every team's finest hour.";
export const TEAM_SPP_IN_MATCH_TOPLIST_NO_DATA_MESSAGE =
  'No team has had its finest hour yet.';
export const COACH_ERAS_ACTIVE_TOPLIST_TIMEOUT_MESSAGE =
  'The historian is still counting how many ages each coach has lived through.';
export const COACH_ERAS_ACTIVE_TOPLIST_NO_DATA_MESSAGE =
  'No coach has left a mark on any age so far.';
export const COACH_MATCH_GAP_TOPLIST_TIMEOUT_MESSAGE =
  'The calendar keeper is still counting the days each coach stayed away.';
export const COACH_MATCH_GAP_TOPLIST_NO_DATA_MESSAGE =
  'No coach has come back for a second match yet.';
export const COACH_AVERAGE_TOPLIST_TIMEOUT_MESSAGE =
  'The abacus goblin dropped the beads halfway through the coaches.';
export const COACH_AVERAGE_TOPLIST_NO_DATA_MESSAGE =
  'No coach has played enough matches to be worth averaging.';
export const COACH_BOUNTY_TOPLIST_TIMEOUT_MESSAGE =
  'The bounty office is still chasing the coaches for their receipts.';
export const COACH_BOUNTY_TOPLIST_NO_DATA_MESSAGE =
  'No coach has so much as a gold piece tied up in bounties.';
export const RACE_TOPLIST_TIMEOUT_MESSAGE =
  'The team wagons are stuck in traffic outside the stadium.';
export const RACE_TOPLIST_NO_DATA_MESSAGE = 'The NAF has collapsed.';
export const POSITION_TOPLIST_TIMEOUT_MESSAGE =
  'The roster clerk is still counting heads position by position.';
export const POSITION_TOPLIST_NO_DATA_MESSAGE =
  'Every roster in the league is blank.';
export const SKILL_TOPLIST_TIMEOUT_MESSAGE =
  'The skill coaches are still leafing through the rulebook.';
export const SKILL_TOPLIST_NO_DATA_MESSAGE =
  'Not a single player has learned a thing.';

// --- /insights command (slash-commands/insights-command.service.ts) ---
export const INSIGHTS_UNMATCHED_CATEGORY_MESSAGE =
  "Even the apothecary can't put that one together.";
export const INSIGHTS_ERA_NOT_FOUND_MESSAGE =
  "The assistant coach can't find that era in the history books.";
export const INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE =
  'The food stands are all out of sausages.';
export const INSIGHTS_SCOPE_CONFLICT_MESSAGE =
  'The referee rejects your request.';
export const INSIGHTS_COMPETITION_NOT_FOUND_MESSAGE =
  "Even the league secretary can't find that competition in the fixture list.";
export const INSIGHTS_CATEGORY_UNSUPPORTED_FOR_COMPETITION_MESSAGE =
  "Even the referee's assistant won't accept your bribes.";
export const INSIGHTS_LEAGUE_NOT_FOUND_MESSAGE =
  'The commissioner has no record of that league in the standings.';
export const INSIGHTS_CATEGORY_UNSUPPORTED_FOR_LEAGUE_MESSAGE =
  'The stadium turnstiles are jammed shut.';
export const INSIGHTS_CATEGORY_UNSUPPORTED_FOR_MATCH_CATEGORY_MESSAGE =
  'The scoreboard scribe has misfiled that stack of match reports.';
// The scope a date toplist's button carries, when it has since been deleted.
export const INSIGHTS_BUTTON_LEAGUE_NOT_FOUND_MESSAGE =
  'That league has packed up its dugouts and left town since this list was posted.';
export const INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE =
  'Somebody has torn that era out of the history books since this list was posted.';
export const INSIGHTS_BUTTON_COMPETITION_NOT_FOUND_MESSAGE =
  'That competition has been struck off the fixture list since this list was posted.';

// --- /deepdive command (slash-commands/deepdive-command.service.ts) and
//     its facts (deepdive/facts/*.service.ts) ---
export const DEEPDIVE_USAGE_MESSAGE =
  'Tell the loremaster what to dig into (try one of the options).';
export const DEEPDIVE_INVALID_TARGET_MESSAGE =
  "The loremaster can't make out that scrawl. Pick one of the suggestions instead.";
export const DEEPDIVE_ERA_NOT_FOUND_MESSAGE =
  'The team wizard has turned themselves into a frog.';
export const DEEPDIVE_ERA_TIMEOUT_MESSAGE =
  'The dwarfs are still reading the Book of Grudges.';
export const DEEPDIVE_RULES_SET_TIMEOUT_MESSAGE =
  'The rules lawyers are still cross-referencing which editions applied.';
export const DEEPDIVE_COMPETITIONS_TIMEOUT_MESSAGE =
  'The tournament clerk is still sorting through the old fixture lists.';
export const DEEPDIVE_EXTERNAL_SYSTEMS_TIMEOUT_MESSAGE =
  'The record-keepers are still arguing over which ledgers count.';
export const DEEPDIVE_NO_COMPETITIONS_MESSAGE =
  'Not a single whistle has blown in this era yet.';
export const DEEPDIVE_COACH_NOT_FOUND_MESSAGE =
  'No such coach has ever signed a contract in these parts.';
export const DEEPDIVE_COACH_TIMEOUT_MESSAGE =
  'The coach is still lost somewhere in the locker-room corridors.';
export const DEEPDIVE_COACH_NO_MATCHES_MESSAGE =
  'This coach has yet to send a single team onto the pitch.';
export const DEEPDIVE_COACH_ERAS_TIMEOUT_MESSAGE =
  'The league registrar is still digging out which eras this coach signed up for.';
export const DEEPDIVE_COACH_CAREER_TIMEOUT_MESSAGE =
  "The archivist is still leafing through this coach's match ledger.";
export const DEEPDIVE_COACH_TEAMS_TIMEOUT_MESSAGE =
  "The equipment manager is still counting up this coach's roster of teams.";
export const DEEPDIVE_COACH_TEAM_CONTEXT_TIMEOUT_MESSAGE =
  'The scribe is still tracking down which races those teams belong to.';
export const DEEPDIVE_COACH_RECENT_TEAM_CONTEXT_TIMEOUT_MESSAGE =
  "The kit manager is still sorting this coach's latest jerseys by race.";
export const DEEPDIVE_COACH_TROPHY_CONTEXT_TIMEOUT_MESSAGE =
  "The engraver is still checking who lifted each of this coach's trophies.";
export const DEEPDIVE_COACH_RECENT_TEAMS_TIMEOUT_MESSAGE =
  "The kit manager is still checking which of this coach's teams took the pitch last.";
export const DEEPDIVE_COACH_TROPHIES_TIMEOUT_MESSAGE =
  "The trophy cabinet is still being unlocked to see what this coach's teams have won.";
export const DEEPDIVE_COACH_TROPHY_LIST_TIMEOUT_MESSAGE =
  "The butler is still carrying this coach's trophies out one at a time.";
export const DEEPDIVE_MULTIPLE_TARGETS_MESSAGE =
  'The referees are arguing amongst themselves about which one you meant — pick a single target.';
export const DEEPDIVE_TEAM_NOT_FOUND_MESSAGE =
  'No such team has ever laced up a pair of boots around here.';
export const DEEPDIVE_TEAM_TIMEOUT_MESSAGE =
  'The team wagon is stuck at the stadium gates.';
export const DEEPDIVE_TEAM_NO_MATCHES_MESSAGE =
  'This team has yet to set a single cleat on the pitch.';
export const DEEPDIVE_TEAM_CAREER_TIMEOUT_MESSAGE =
  'The team historian is still thumbing through the match-day programmes.';
export const DEEPDIVE_TEAM_PLAYERS_TIMEOUT_MESSAGE =
  'The roster manager is still tallying up who did what on the pitch.';
export const DEEPDIVE_TEAM_PLAYER_CONTEXT_TIMEOUT_MESSAGE =
  'The team scout is still checking which positions those players line up in.';
export const DEEPDIVE_TEAM_HONOR_CONTEXT_TIMEOUT_MESSAGE =
  'The team scout is still checking which positions the prize winners played.';
export const DEEPDIVE_TEAM_ERAS_TIMEOUT_MESSAGE =
  'The league registrar is still digging out which eras this team signed up for.';
export const DEEPDIVE_TEAM_HONORS_TIMEOUT_MESSAGE =
  'The trophy cabinet is still being unlocked to see what this lot have won.';
export const DEEPDIVE_TEAM_HONOR_LIST_TIMEOUT_MESSAGE =
  "The kit boy is still lugging this team's silverware up from the cellar.";
export const DEEPDIVE_PLAYER_NOT_FOUND_MESSAGE =
  'No such player has ever pulled on a jersey in this league.';
export const DEEPDIVE_PLAYER_TIMEOUT_MESSAGE =
  'The player is still stuck in the shower block after the match.';
export const DEEPDIVE_PLAYER_COUNTS_TIMEOUT_MESSAGE =
  'The stat-keeper is still tallying up everything this player got up to.';
export const DEEPDIVE_PLAYER_NO_EVENTS_MESSAGE =
  "This player hasn't done anything worth writing home about yet.";
export const DEEPDIVE_PLAYER_HONORS_TIMEOUT_MESSAGE =
  "The groundskeeper is still polishing this one's share of the trophy cabinet.";
export const DEEPDIVE_PLAYER_HONOR_LIST_TIMEOUT_MESSAGE =
  "The engraver is still reading this one's name off the trophies.";
export const DEEPDIVE_PLAYER_DEATH_TIMEOUT_MESSAGE =
  'The apothecary is still filling in the paperwork on how this one went down.';
export const DEEPDIVE_PLAYER_KILLS_TIMEOUT_MESSAGE =
  'The undertaker is still counting the bodies this one left behind.';
export const DEEPDIVE_PLAYER_KILL_LIST_TIMEOUT_MESSAGE =
  "The gravedigger is still reading out the headstones of this one's victims.";
export const DEEPDIVE_STAR_PLAYER_NOT_FOUND_MESSAGE =
  'No star of that name has ever taken an inducement fee around here.';
export const DEEPDIVE_STAR_PLAYER_TIMEOUT_MESSAGE =
  "The star's agent is still haggling over the appearance fee.";
export const DEEPDIVE_STAR_PLAYER_HIRES_TIMEOUT_MESSAGE =
  'The bookkeeper is still adding up every contract this one has signed.';
export const DEEPDIVE_STAR_PLAYER_NO_HIRES_MESSAGE =
  "No record of any team paying this one's appearance fee — yet.";
export const DEEPDIVE_STAR_PLAYER_CHARACTERISTICS_TIMEOUT_MESSAGE =
  "The agent is still reading this star's numbers out of every rulebook he owns.";
export const DEEPDIVE_STAR_PLAYER_NO_CHARACTERISTICS_MESSAGE =
  'No rulebook in the archive says what this star brings to the pitch.';
export const DEEPDIVE_STAR_PLAYER_SKILLS_TIMEOUT_MESSAGE =
  'The agent is still reciting everything his client claims he can do.';
export const DEEPDIVE_STAR_PLAYER_KEYWORDS_TIMEOUT_MESSAGE =
  'The agent is still arguing about which keywords apply to his client.';
export const DEEPDIVE_PLAYER_STAR_TIMEOUT_MESSAGE =
  'The scout is still checking whether this one signs autographs.';
export const DEEPDIVE_PLAYER_CHARACTERISTICS_TIMEOUT_MESSAGE =
  'The team physician is still measuring this one up against the rulebook.';
export const DEEPDIVE_PLAYER_SKILLS_TIMEOUT_MESSAGE =
  'The coaching staff are still arguing over what this one has actually learned.';
export const DEEPDIVE_PLAYER_INCREASES_TIMEOUT_MESSAGE =
  'The strength trainer is still working out how much this one has improved.';
export const DEEPDIVE_PLAYER_KEYWORDS_TIMEOUT_MESSAGE =
  'The team secretary is still checking what this one is written down as.';
export const DEEPDIVE_RACE_NOT_FOUND_MESSAGE =
  'No such race has ever fielded a team in these parts.';
export const DEEPDIVE_RACE_TIMEOUT_MESSAGE =
  "The loremaster is still tracing this race's bloodline.";
export const DEEPDIVE_RACE_ERAS_TIMEOUT_MESSAGE =
  'The archivist is still checking which eras this race turned up in.';
export const DEEPDIVE_RACE_TEAMS_TIMEOUT_MESSAGE =
  'The scout is still counting how many teams of this race took the field.';
export const DEEPDIVE_RACE_TEAM_CONTEXT_TIMEOUT_MESSAGE =
  'The scout is still tracking down which coaches those teams belong to.';
export const DEEPDIVE_RACE_NO_TEAMS_MESSAGE =
  'No team of this race has taken the field yet.';
export const DEEPDIVE_RACE_POSITIONS_TIMEOUT_MESSAGE =
  'The team secretary is still leafing through the roster this lot are allowed.';
export const DEEPDIVE_POSITION_NOT_FOUND_MESSAGE =
  'Nobody has ever lined up in a role by that name around here.';
export const DEEPDIVE_POSITION_TIMEOUT_MESSAGE =
  'The rules committee is still arguing over what this one does on the pitch.';
export const DEEPDIVE_POSITION_CHARACTERISTICS_TIMEOUT_MESSAGE =
  'The clerk is still copying this one out of the rulebooks, edition by edition.';
export const DEEPDIVE_POSITION_NO_CHARACTERISTICS_MESSAGE =
  'No rulebook in the archive says what this one is worth.';
export const DEEPDIVE_POSITION_SKILLS_TIMEOUT_MESSAGE =
  'The clerk is still working out which skills this one turns up with.';
export const DEEPDIVE_POSITION_KEYWORDS_TIMEOUT_MESSAGE =
  'The clerk is still deciding what to call this lot in the rulebook.';
export const DEEPDIVE_POSITION_PLAYER_COUNT_TIMEOUT_MESSAGE =
  'The registrar is still counting everyone who ever took this spot.';
export const DEEPDIVE_POSITION_TOP_PLAYERS_TIMEOUT_MESSAGE =
  'The scouts are still arguing over who wore this one best.';
export const DEEPDIVE_POSITION_NO_PLAYERS_MESSAGE =
  'Not one player has ever taken this spot on the pitch.';
export const DEEPDIVE_POSITION_PLAYER_CONTEXT_TIMEOUT_MESSAGE =
  'The scout is still tracking down which teams and coaches those players turned out for.';
export const DEEPDIVE_COMPETITION_NOT_FOUND_MESSAGE =
  'The league secretary has no such competition on the fixture list.';
export const DEEPDIVE_COMPETITION_TIMEOUT_MESSAGE =
  'The tournament clerk is still digging the trophy out of the cabinet.';
export const DEEPDIVE_COMPETITION_TEAMS_TIMEOUT_MESSAGE =
  'The turnstile operators are still tallying who turned up to play.';
export const DEEPDIVE_COMPETITION_TEAM_CONTEXT_TIMEOUT_MESSAGE =
  'The clerk is still tracking down which races and coaches turned up to this competition.';
export const DEEPDIVE_COMPETITION_NO_TEAMS_MESSAGE =
  'Not a single team has signed up for this competition yet.';
export const DEEPDIVE_COMPETITION_MATCH_COUNTS_TIMEOUT_MESSAGE =
  'The fixture clerk is still counting the matches on the schedule.';
export const DEEPDIVE_COMPETITION_TROPHIES_TIMEOUT_MESSAGE =
  'The presentation party is still wheeling the silverware out onto the pitch.';
export const DEEPDIVE_COMPETITION_TROPHY_CONTEXT_TIMEOUT_MESSAGE =
  'The announcer is still checking who these winners actually play for.';
export const DEEPDIVE_TROPHY_NOT_FOUND_MESSAGE =
  'No such trophy has ever been polished in this cabinet.';
export const DEEPDIVE_TROPHY_TIMEOUT_MESSAGE =
  'The curator is still fumbling with the keys to the trophy cabinet.';
export const DEEPDIVE_TROPHY_RULE_TIMEOUT_MESSAGE =
  'The committee is still debating what this trophy is actually awarded for.';
export const DEEPDIVE_TROPHY_RECIPIENTS_TIMEOUT_MESSAGE =
  'The engraver is still working down the list of names on the plinth.';
export const DEEPDIVE_TROPHY_RECIPIENT_LIST_TIMEOUT_MESSAGE =
  'The herald is still clearing his throat before reading out the winners.';
export const DEEPDIVE_TROPHY_NO_RECIPIENTS_MESSAGE =
  'Nobody has got their hands on this one yet.';
export const DEEPDIVE_TROPHY_RECIPIENT_CONTEXT_TIMEOUT_MESSAGE =
  'The clerk is still tracking down which races, teams and coaches these recipients belong to.';
export const DEEPDIVE_COMPETITION_GROUP_NOT_FOUND_MESSAGE =
  'No such recurring fixture has ever been pencilled into the calendar.';
export const DEEPDIVE_COMPETITION_GROUP_TIMEOUT_MESSAGE =
  'The fixture secretary is still leafing back through the old calendars.';
export const DEEPDIVE_COMPETITION_GROUP_TROPHIES_TIMEOUT_MESSAGE =
  'The silversmith is still hunting down which cups belong on this shelf.';
export const DEEPDIVE_COMPETITION_GROUP_COMPETITIONS_TIMEOUT_MESSAGE =
  'The archivist is still stacking up every year this one has been run.';
export const DEEPDIVE_COMPETITION_GROUP_NO_TROPHIES_MESSAGE =
  'Not one piece of silverware rides on this one.';
export const DEEPDIVE_COMPETITION_GROUP_NO_COMPETITIONS_MESSAGE =
  'This fixture has never actually been played.';

// --- League deepdive (deepdive/facts/league-deepdive.service.ts) ---
export const DEEPDIVE_LEAGUE_NOT_FOUND_MESSAGE =
  'No league by that name has ever been chartered.';
export const DEEPDIVE_LEAGUE_TIMEOUT_MESSAGE =
  'The registrar is still digging the league charter out of the vault.';
export const DEEPDIVE_LEAGUE_COMPETITION_GROUPS_TIMEOUT_MESSAGE =
  'The fixture secretary is still listing every fixture this league runs.';
export const DEEPDIVE_LEAGUE_TROPHIES_TIMEOUT_MESSAGE =
  'The silversmith is still counting the cups on the league shelf.';
export const DEEPDIVE_LEAGUE_NO_COMPETITION_GROUPS_MESSAGE =
  'This league has never scheduled a single fixture.';
export const DEEPDIVE_LEAGUE_NO_TROPHIES_MESSAGE =
  'This league keeps no silverware of its own.';

// --- Debug commands and their buttons (slash-commands/debug/*.service.ts) ---
// Deliberately plain rather than in-universe: this is maintainer tooling
// behind the `debug` naming prefix, not a reply a coach is meant to enjoy.
export const DEBUG_INTERACTIONS_NO_RESULTS_MESSAGE =
  'No matching interactions found.';
export const DEBUG_NO_USAGE_RECORDED_MESSAGE =
  'No bot usage recorded for those filters.';
export const DEBUG_FILTER_USAGE_NO_RESULTS_MESSAGE =
  'No bot usage recorded in that period.';
export const DEBUG_RETRIGGER_EVENT_NOT_FOUND_MESSAGE =
  'That interaction is no longer on record.';
export const DEBUG_RETRIGGER_HANDLER_NOT_FOUND_MESSAGE =
  'Nothing answers to that any more - it has been renamed or removed.';
export const DEBUG_RETRIGGER_ACTS_AS_INVOKER_MESSAGE =
  'That command acts in the name of whoever runs it, so it cannot be run again from here.';
export const DEBUG_RETRIGGER_PRIVATE_MESSAGE =
  'That was a private choice of whoever clicked, so it cannot be made again from here.';
export const DEBUG_RETRIGGER_BUTTON_NOT_FOUND_MESSAGE =
  'That button no longer does anything - its handler has been renamed or removed.';
export const DEBUG_RETRIGGER_SELECT_MENU_NOT_FOUND_MESSAGE =
  'That select menu no longer does anything - its handler has been renamed or removed.';
// Wording deliberately kept identical to discord-client's own
// ACCESS_DENIED_MESSAGE
// (packages/discord-client/src/interaction-reply-shape.service.ts), so a
// refused retrigger reads the same as the refused command, even though the two
// packages don't share a message module.
export const DEBUG_RETRIGGER_ACCESS_DENIED_MESSAGE =
  "You don't have permission to use this command.";

// --- Debug incomplete-import command (slash-commands/debug/debug-incomplete-import-*.service.ts) ---
// Plain maintainer wording, like the other debug messages.
export const DEBUG_INCOMPLETE_IMPORT_NO_RESULTS_MESSAGE =
  'No players with incomplete import data.';
export const DEBUG_INCOMPLETE_IMPORT_ACCESS_DENIED_MESSAGE =
  "You don't have permission to page through this list.";

// --- Import TP command (slash-commands/admin/import-tp-command.service.ts) ---
// Deliberately plain rather than in-universe: this is administrator tooling.
export const IMPORT_TP_UNSUPPORTED_URL_MESSAGE =
  'That is not a TP page this command can import. Give the URL of a TP competition (or its scores page), match, team roster, or the official teams page.';
export const IMPORT_TP_DISABLED_MESSAGE =
  'TP scraping is disabled in this deployment, so nothing can be imported from TP right now.';
export const IMPORT_TP_UNDERWAY_MESSAGE =
  'Import underway. It can take a long while, because requests to TP are paced. The result will appear here when it is finished, or as a new message in this channel if Discord no longer lets this one be updated. Such a new message is visible to everyone in the channel.';
// Replaces the underway text, above the progress lines, once the import
// reports progress.
export const IMPORT_TP_PROGRESS_MESSAGE =
  'The import is running. It can take a long while, because requests to TP are paced. The result will appear here when it is finished, or as a new message in this channel if Discord no longer lets this one be updated. Such a new message is visible to everyone in the channel.';
// Shown instead when /importtp is retriggered from /debuginteractions, whose
// reply has no channel-message fallback.
export const IMPORT_TP_RETRIGGER_UNDERWAY_MESSAGE =
  'Import underway. It can take a long while, because requests to TP are paced. The result will appear here when it is finished, unless Discord no longer lets this reply be updated by then; the import itself still finishes.';

// Shown instead of starting an import while the bot is shutting down.
export const IMPORT_TP_RESTARTING_MESSAGE =
  'The bot is restarting, so it is not starting new imports right now. Run /importtp again in a minute or two.';

// --- Bounty admin commands (slash-commands/bounty/bounty-reply.service.ts) ---
// Deliberately plain rather than in-universe: this is administrator tooling.
export const BOUNTY_PLAYER_NOT_FOUND_MESSAGE =
  'No such player. Pick a player from the suggestions.';
export const BOUNTY_PLAYER_GONE_MESSAGE =
  'That player is dead or retired, so no bounty can be put on them.';
export const BOUNTY_TEAM_NOT_FOUND_MESSAGE =
  'No such team. Pick the paying team from the suggestions.';
export const BOUNTY_SAME_TEAM_MESSAGE =
  'A team cannot put a bounty on one of its own players.';
export const BOUNTY_NO_TEAM_ERA_MESSAGE =
  "That team does not play in the player's era, so it cannot pay a bounty on them.";
export const BOUNTY_ERA_ENDED_MESSAGE =
  "That player's era has ended, so no bounty can be put on them.";
export const BOUNTY_BLANK_REASON_MESSAGE = 'Give a reason for the bounty.';
export const BOUNTY_NOT_FOUND_MESSAGE =
  'No such bounty. Pick a bounty from the suggestions.';
export const BOUNTY_NOT_ACTIVE_MESSAGE =
  'That bounty is no longer active, so it cannot be changed or removed.';
export const BOUNTY_NOTHING_TO_EDIT_MESSAGE =
  'Give a new amount, a new reason or a new photo.';
export const BOUNTY_PHOTO_REQUIRED_MESSAGE =
  "Attach a photo of the player: it is shown on the player's wanted announcement.";
export const BOUNTY_PHOTO_NOT_IMAGE_MESSAGE =
  'The photo must be a PNG, JPEG, GIF or WebP image of at most 8 MB.';
export const BOUNTY_PHOTO_DOWNLOAD_FAILED_MESSAGE =
  'The photo could not be downloaded from Discord. Try again.';

// Shown while a bounty command stores its change and updates the
// bounties-channel announcement; the confirmation or error replaces it.
export const BOUNTY_ADD_DEFERRED_MESSAGE =
  'Adding the bounty. The result will appear here in a moment.';
export const BOUNTY_EDIT_DEFERRED_MESSAGE =
  'Editing the bounty. The result will appear here in a moment.';
export const BOUNTY_REMOVE_DEFERRED_MESSAGE =
  'Removing the bounty. The result will appear here in a moment.';

// Footer of a bounty command's confirmation when the bounties-channel
// announcement could not be updated after the change was stored.
export const BOUNTY_ANNOUNCEMENT_FAILED_NOTE =
  'The bounty change is saved, but its announcement in the bounties channel could not be updated.';

// --- Default league startup check (default-league-check.service.ts) ---
export const DEFAULT_LEAGUE_NOT_FOUND_MESSAGE =
  'the commissioner has no league by that name on the books, so insights cover every league until one turns up.';

// --- Open nominations command (slash-commands/nomination/open-nominations-command.service.ts) ---
// Deliberately plain rather than in-universe: this is administrator tooling.
export const OPEN_NOMINATIONS_NOT_FOUND_MESSAGE =
  'No such competition. Pick one from the suggestions.';
export const OPEN_NOMINATIONS_NOT_ACCEPTING_MESSAGE =
  'That competition has no trophy that takes nominations.';
export const OPEN_NOMINATIONS_ALREADY_OPENED_MESSAGE =
  'Nominations have already been opened for that competition.';
export const OPEN_NOMINATIONS_NO_PLAYED_MATCH_MESSAGE =
  'That competition has no played match yet, so there is nothing to nominate anyone for.';
export const OPEN_NOMINATIONS_ALREADY_AWARDED_MESSAGE =
  'The trophy that takes nominations has already been awarded for that competition.';

// --- Nominate command (slash-commands/nomination/nominate-command.service.ts) ---
export const NOMINATE_DEFERRED_MESSAGE =
  'Handing in your nomination. The result will appear here in a moment.';
export const NOMINATE_PLAYER_NOT_PICKED_MESSAGE =
  'The commissioner needs a player from the suggestions. Pick one of those.';
export const NOMINATE_BLANK_REASON_MESSAGE =
  'A nomination needs a reason. Tell the commissioner what the player did.';
export const NOMINATE_CLOSED_MESSAGE =
  'That competition is not taking nominations right now.';
export const NOMINATE_NOT_ELIGIBLE_MESSAGE =
  'That player cannot be nominated: star players never can, and others need to have done something in the competition or be available on a team registered for it.';
export const NOMINATE_MATCH_NOT_OFFERED_MESSAGE =
  "That is not a played match of the player's team in this competition. Pick one from the suggestions, or leave the match out.";
export const NOMINATION_POST_FAILED_NOTE =
  'It could not be posted in the nominations channel, though.';

// --- Nominations command and its page buttons
//     (slash-commands/nomination/nomination*-*.service.ts) ---
export const NOMINATIONS_NONE_MESSAGE =
  'The commissioner has no nominations on file there. Pick a competition from the suggestions.';
export const NOMINATIONS_NONE_LEFT_MESSAGE =
  'Every nomination on that list has since been taken back, so there are none left to show.';
export const NOMINATIONS_TIMEOUT_MESSAGE =
  'The commissioner is still rummaging through the ballot box. Try again in a moment.';

// --- Remove nomination command (slash-commands/nomination/remove-nomination-command.service.ts) ---
export const REMOVE_NOMINATION_DEFERRED_MESSAGE =
  'Taking the nomination back. The result will appear here in a moment.';
export const REMOVE_NOMINATION_NOT_FOUND_MESSAGE =
  'No such nomination, or it has already been removed. Pick one from the suggestions.';
export const REMOVE_NOMINATION_NOT_OWNER_MESSAGE =
  'That nomination is not yours to take back.';
export const REMOVE_NOMINATION_CLOSED_MESSAGE =
  'Nominations are closed for that competition, so only a league administrator can remove one now.';
export const REMOVE_NOMINATION_AWARDED_MESSAGE =
  'The trophy has already been awarded for that competition, so its nominations stay.';
export const REMOVE_NOMINATION_UNAWARDED_MESSAGE =
  'Voting is over for that competition, so its nominations stay.';
export const REMOVE_NOMINATION_POST_FAILED_NOTE =
  'Its post in the nominations channel could not be deleted, though.';

// --- Given-up events command (slash-commands/admin/given-up-events-*.service.ts) ---
// Deliberately plain rather than in-universe: this is administrator tooling.
export const GIVEN_UP_EVENTS_NONE_MESSAGE = 'No unresolved give-ups.';
export const GIVE_UP_DISMISS_ALREADY_RESOLVED_MESSAGE =
  'That give-up is already resolved or no longer exists. Run /givenupevents for the current list.';
export const GIVE_UP_REPLAY_ALREADY_RESOLVED_MESSAGE =
  'Nothing to replay: that give-up is already resolved or no longer exists. Run /givenupevents for the current list.';
export const GIVE_UP_UNKNOWN_SUBSCRIBER_MESSAGE =
  'The subscriber that gave up is no longer part of the bot, so the event cannot be replayed. Dismiss the give-up instead.';
export const GIVE_UP_UNPARSEABLE_EVENT_MESSAGE =
  'The stored event no longer matches the current event schema, so there is nothing to replay. Dismiss the give-up instead.';
export const GIVE_UP_REPLAY_BUSY_MESSAGE =
  'This give-up is being replayed, or too many replays are already running. Try again in a moment, or run /givenupevents to see whether it resolved.';
export const GIVE_UP_ACCESS_DENIED_MESSAGE =
  "You don't have permission to resolve give-ups.";
export const GIVE_UP_DISMISS_BUSY_MESSAGE =
  'A replay is working on this give-up, so it was not dismissed. Try again in a moment, or run /givenupevents to see whether it resolved.';
// Shown while a Replay button runs the subscriber; the result replaces it.
export const GIVE_UP_REPLAY_DEFERRED_MESSAGE =
  'Replaying the event. The result will appear here in a moment.';
// Shown while a Dismiss button waits for the give-up; the result replaces it.
export const GIVE_UP_DISMISS_DEFERRED_MESSAGE =
  'Dismissing the give-up. The result will appear here in a moment.';

// --- Season MVP voting (nominations/nomination-vote-handler.service.ts) ---
export const VOTE_NOT_ALLOWED_MESSAGE =
  'Only coaches with the voter role have a vote here.';
export const VOTE_NOT_STARTED_MESSAGE =
  'The ballot is still being handed out. Try again in a moment.';
export const VOTE_CLOSED_MESSAGE = 'Voting is over on that ballot.';
export const VOTE_NOT_CANDIDATE_MESSAGE =
  'That player is no longer a candidate. Press Vote again and pick someone else.';
export const VOTE_NO_CANDIDATES_MESSAGE =
  'Every nomination has been taken back, so there is nobody to vote for.';
