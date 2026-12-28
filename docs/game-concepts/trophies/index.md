# Trophies

A [trophy](../../glossary.md#trophy) is a curated, named award a [team](../teams/index.md) or an individual [player](../players/index.md) can win.

- A trophy has a name and an optional description of its award criteria — the description is optional because a trophy may be known by name well before its criteria are documented.
- A trophy is scoped to exactly one of a [competition group](../competitions/index.md#competition-groups) or a [league](../leagues/index.md), never both and never neither. A group-scoped trophy (e.g. "Major Gold") is awarded through every competition in that recurring group; a league-scoped trophy is a lifetime-achievement style award that any competition in the league can grant.
- A trophy's recipient kind — team or individual player — is fixed at creation and does not vary from one award to the next.
- A trophy is curated as granting a skill or not: whether an award of it gives its player a skill outside the player's advancements. An example is [tLoEG](../../glossary.md#tloeg)'s Gudarnas Förkämpe (a free mutation). This is curated data, not a rule the tracker enforces: an award's granted skill (below) is not checked against it.
- A trophy is curated as accepting nominations or not: whether coaches nominate players for it. A [competition](../competitions/index.md) takes nominations when such a trophy is scoped to its competition group or to that group's league.
- A trophy has a curated sort order: where it sits in any list of trophies that is not chronological, such as the trophy catalog, a competition's awards, or a competition group's or league's trophies, with the name breaking ties. Chronological award lists keep their date order and use it, then the name, to order the awards of one competition. It is curated rather than alphabetical so that, for example, gold comes before silver and bronze.
- Trophies are curated by hand rather than inferred from source data, for the same reason [competition groups](../competitions/index.md#competition-groups) are: a source system's label text alone (e.g. `1st`) cannot disambiguate which trophy is meant. See [docs/import-manual](../../import-manual/data-file-format.md#trophies) for how the curated catalog is maintained.

## Trophy award

A [trophy award](../../glossary.md#trophy-award) is one concrete instance of a trophy being given out, in one [competition](../competitions/index.md), to one recipient.

- It always identifies a [team era](../team-eras/index.md), even when the award goes to a player: a player never changes teams, so which team the award belongs to is unambiguous regardless of recipient kind.
- It additionally identifies a [player](../players/index.md), but only when its trophy is a player trophy.
- Its recipient kind must match its trophy's, and the competition it was awarded in must fall inside the trophy's curated scope — a Major-Season trophy cannot be awarded for a Minor-Season competition.
- The same recipient cannot receive the same trophy more than once for the same competition.
- A player award can name a **granted skill**: a skill the trophy itself gives its player, outside the player's advancements. [tLoEG](../../glossary.md#tloeg)'s Gudarnas Förkämpe gives its player a free mutation. Holding the award is what entitles the player to the skill, so an award may name a skill before the player's own skill list shows it, and an award that names none is normal: the player has not chosen yet, or the sources do not settle which skill it was. A team award never grants a skill.
