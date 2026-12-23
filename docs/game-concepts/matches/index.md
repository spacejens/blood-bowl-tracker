# Matches

A [match](../../glossary.md#match) is a single game of Blood Bowl played within a [competition](../competitions/index.md).

- A match belongs to exactly one [competition](../competitions/index.md).
- A match involves two or more [team eras](../team-eras/index.md). Almost all matches have exactly two; more than two is a rare variant.
- A match contains zero or more [match events](../match-events/index.md).
- A match has a mandatory display name (e.g. "Final", "Vecka 40-41"). Names are not unique and must never be used as an external ID.
- A match has a mandatory [match category](../../glossary.md#match-category) describing its stage within the competition.
  - The normal category is the default for routine league and cup play, and the other categories mark the special stages of a cup or a season.
  - The exact values are `MATCH_CATEGORIES` in `packages/domain-enums/src/matches.ts`.
  - There is no "unknown" value — an importer that cannot classify a match must fail rather than guess.
  - A category must be consistent with its competition's type (a cup-stage category only on a cup, a season-stage category only on a season); this is enforced in application code, not in the database.
- A match exists before it is played. An unplayed match may have a scheduled time, and is flagged as removed when its source stops listing it before it was played. A played match has the time it was played, and no scheduled time.
- Each participating team era in a played match has a score: its final touchdown count for the match. It is computed once at import time from the match's touchdown events and kept alongside that team's participation, a deliberate duplication so the score never has to be recounted from the events. Before the match is played the stored score is 0 and means nothing.
- A played match has an outcome: either a specific winning participant, or a draw. A played match without a winner always and only means a draw, because its outcome is fully resolved at import time. An importer that cannot determine the outcome fails rather than guessing. An unplayed match has no winner either, but that means it has no result yet, not a draw.
