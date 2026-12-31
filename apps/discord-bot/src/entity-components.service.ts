import { Injectable } from '@nestjs/common';
import { ButtonStyle, ComponentType } from 'discord.js';

import type { ButtonCustomIdPrefix } from './deepdive/button-custom-ids';
import {
  COACH_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
  ERA_BUTTON_CUSTOM_ID_PREFIX,
  LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
  ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  POSITION_BUTTON_CUSTOM_ID_PREFIX,
  RACE_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from './deepdive/button-custom-ids';
import type {
  EntityOptionDescriptions,
  EntityOptionTarget,
} from './entity-option-descriptions.service';
import { EntityOptionDescriptionsService } from './entity-option-descriptions.service';
import { NumberFormatterService } from './shared/number-formatter.service';

/** Discord allows at most 5 buttons per action row and 5 action rows per message. */
const MAX_BUTTONS_PER_ROW = 5;
const MAX_ACTION_ROWS = 5;

/** Most entries that can still be shown as one button each (5 rows × 5 buttons). */
const MAX_BUTTON_ENTRIES = MAX_BUTTONS_PER_ROW * MAX_ACTION_ROWS;

/** Discord allows at most 25 options in a single string select menu. */
const MAX_OPTIONS_PER_SELECT = 25;

/** Discord rejects a longer button label, or select-menu option label or description. */
const MAX_BUTTON_LABEL_LENGTH = 80;
const MAX_OPTION_TEXT_LENGTH = 100;

/** Infix that turns a routing prefix into a select menu's own custom id. */
const SELECT_MENU_CUSTOM_ID_INFIX = 'menu:';

/**
 * Discord rejects a button or select-menu option with an empty label, which
 * fails the whole interaction. Some imported entities genuinely have no name,
 * so blank labels fall back to a zero-width space: valid for Discord (unlike
 * a non-breaking space, which Discord's API rejects as blank too — verified
 * against the live API), and visually blank, matching the fact that there is
 * no name to show.
 */
const BLANK_LABEL = '\u200b';

/**
 * Emoji for a feature scoped to a specific calendar date rather than to one
 * entity: the on-this-date insight's embed title, and the date drill-down
 * buttons the date toplists render. Exported separately as well as keyed into
 * `ENTITY_EMOJI_BY_PREFIX`, because the embed title uses it outside any button
 * context.
 */
export const CALENDAR_EMOJI = '📅';

/**
 * The button colour each destination type gets, so a coach can tell coach
 * buttons from team buttons from player buttons at a glance without reading
 * every label. Discord offers only four usable styles (Link navigates to a
 * URL and Premium is for purchases), so some of the twelve destination types share colours:
 * the six "container" types (era, competition, competition group, league, trophy,
 * on-this-date) share Secondary, and the four "who played" types (coach, team, race and
 * position) share Success, because red would read as a destructive-action
 * colour for routine navigation among these look-alike types. Player is the sole user of
 * Primary. Star player takes Danger, the last unused style: it is the one
 * destination type that is not routine navigation but a single marquee entity
 * (a hired mercenary, not a team/coach/race a coach browses through), so red
 * reads as "special/headline" there rather than "destructive".
 *
 * The `Record<ButtonCustomIdPrefix, ButtonStyle>` annotation is deliberate:
 * TypeScript requires every member of the union to appear as a key, so adding
 * a further prefix constant fails the build here until someone chooses its
 * colour. Do not add a runtime fallback — that would let a new destination
 * type ship silently mis-coloured.
 */
const BUTTON_STYLE_BY_PREFIX: Record<ButtonCustomIdPrefix, ButtonStyle> = {
  [ERA_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Secondary,
  [COMPETITION_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Secondary,
  [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Secondary,
  [LEAGUE_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Secondary,
  [TROPHY_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Secondary,
  [ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Secondary,
  [COACH_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Success,
  [TEAM_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Success,
  [PLAYER_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Primary,
  [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Danger,
  [RACE_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Success,
  [POSITION_BUTTON_CUSTOM_ID_PREFIX]: ButtonStyle.Success,
};

/**
 * The emoji each destination type gets, rendered by Discord in the component's
 * own `emoji` field (not prefixed into the label). Colour alone cannot carry
 * type identity: Discord offers only four usable button styles for twelve and
 * counting destination types, and select-menu options have no colour at all,
 * so a coach and a competition would be indistinguishable in a long list.
 * Emoji is the primary type signal; `BUTTON_STYLE_BY_PREFIX` remains an
 * independent secondary one.
 *
 * The choices: a clock for a time period (era), a clipboard for
 * tactics/coaching (coach), a shield for a team crest (team), a jersey for an
 * individual player (player), a star for a star player (star-player), a double
 * helix for species/ancestry (race), a stadium for a single event
 * (competition), a repeat symbol for a recurring series (competition group),
 * a classical building for the institution a whole league is, one level above
 * the competition group's repeat symbol (league), a trophy cup for an award
 * (trophy), a calendar for a recurring calendar date (on-this-date), and a
 * runner for a playing role on the pitch (position) — deliberately distinct
 * from the player's jersey, since a position is a role, not an individual.
 *
 * The `Record<ButtonCustomIdPrefix, string>` annotation is deliberate, exactly
 * as it is for the colour map above: TypeScript requires every member of the
 * union to appear as a key, so adding a further prefix constant fails the build
 * here until someone chooses its emoji. Do not add a runtime fallback — that
 * would let a new destination type ship with the wrong icon.
 */
const ENTITY_EMOJI_BY_PREFIX: Record<ButtonCustomIdPrefix, string> = {
  [ERA_BUTTON_CUSTOM_ID_PREFIX]: '🕰️',
  [COACH_BUTTON_CUSTOM_ID_PREFIX]: '📋',
  [TEAM_BUTTON_CUSTOM_ID_PREFIX]: '🛡️',
  [PLAYER_BUTTON_CUSTOM_ID_PREFIX]: '🎽',
  [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX]: '⭐',
  [RACE_BUTTON_CUSTOM_ID_PREFIX]: '🧬',
  [POSITION_BUTTON_CUSTOM_ID_PREFIX]: '🏃',
  [COMPETITION_BUTTON_CUSTOM_ID_PREFIX]: '🏟️',
  [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX]: '🔁',
  [LEAGUE_BUTTON_CUSTOM_ID_PREFIX]: '🏛️',
  [TROPHY_BUTTON_CUSTOM_ID_PREFIX]: '🏆',
  [ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX]: CALENDAR_EMOJI,
};

/**
 * What a select menu's placeholder calls its entries, article included, so a
 * message with several menus says which one holds the players and which the
 * teams ("Choose a player") instead of a generic "Choose one".
 *
 * The `Record<ButtonCustomIdPrefix, string>` annotation is deliberate, as for
 * the colour and emoji maps above: adding a further prefix constant fails the
 * build here until someone names its entries. Do not add a runtime fallback.
 */
const SELECT_ENTRY_KIND_BY_PREFIX: Record<ButtonCustomIdPrefix, string> = {
  [ERA_BUTTON_CUSTOM_ID_PREFIX]: 'an era',
  [COACH_BUTTON_CUSTOM_ID_PREFIX]: 'a coach',
  [TEAM_BUTTON_CUSTOM_ID_PREFIX]: 'a team',
  [PLAYER_BUTTON_CUSTOM_ID_PREFIX]: 'a player',
  [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX]: 'a star player',
  [RACE_BUTTON_CUSTOM_ID_PREFIX]: 'a race',
  [POSITION_BUTTON_CUSTOM_ID_PREFIX]: 'a position',
  [COMPETITION_BUTTON_CUSTOM_ID_PREFIX]: 'a competition',
  [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX]: 'a competition group',
  [LEAGUE_BUTTON_CUSTOM_ID_PREFIX]: 'a league',
  [TROPHY_BUTTON_CUSTOM_ID_PREFIX]: 'a trophy',
  [ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX]: 'a date',
};

/** One drill-down target: a routing prefix (see `deepdive/button-custom-ids.ts`), the bare entity id, and the text to show. */
export interface EntityComponentEntry extends EntityOptionTarget {
  label: string;
}

interface EntityButton {
  type: ComponentType.Button;
  style: ButtonStyle;
  label: string;
  custom_id: string;
  /** Discord's native button emoji field; `name` is the unicode emoji itself. */
  emoji: { name: string };
}

export interface EntityButtonRow {
  type: ComponentType.ActionRow;
  components: EntityButton[];
}

interface EntitySelectOption {
  label: string;
  value: string;
  /** The second line, left out when there is nothing to say. */
  description?: string;
  /** Discord's native option emoji field; `name` is the unicode emoji itself. */
  emoji: { name: string };
}

interface EntitySelectMenu {
  type: ComponentType.StringSelect;
  custom_id: string;
  placeholder: string;
  options: EntitySelectOption[];
}

export interface EntitySelectRow {
  type: ComponentType.ActionRow;
  components: EntitySelectMenu[];
}

/** One select menu to render, before its options' second lines are known. */
interface PlannedMenu {
  prefix: ButtonCustomIdPrefix;
  placeholder: string;
  entries: EntityComponentEntry[];
}

type EntityComponentRow = EntityButtonRow | EntitySelectRow;

export interface EntityComponents {
  components: EntityComponentRow[];
  /**
   * Line to append to the embed description when entries did not fit, e.g.
   * `…and 3 more without a link.`; `undefined` when everything got a component.
   * The embed text still lists those entries — only their drill-down
   * component is missing, hence "without a link" rather than "not shown".
   */
  overflowNote: string | undefined;
}

/**
 * Builds the drill-down components for a list of entities. Shared by the
 * `/insights` leaderboard and era-list embeds and every `/deepdive` fact, so
 * the dedupe/cap/chunk/select logic lives in exactly one place.
 *
 * Up to `MAX_BUTTON_ENTRIES` entries render as buttons.
 * Past that a message cannot show a button each, so the whole list switches to
 * select menus — one menu per routing prefix group, chunked to
 * `MAX_OPTIONS_PER_SELECT` options, until the 5 action rows are used up.
 * Anything left over is reported through `overflowNote` instead of being
 * dropped silently.
 *
 * Select-menu options also get a second line from
 * `EntityOptionDescriptionsService`, which is asked only about the options that
 * are rendered. Buttons have no room for one, so they cost no lookup.
 */
@Injectable()
export class EntityComponentsService {
  constructor(
    private readonly numberFormatter: NumberFormatterService,
    private readonly optionDescriptions: EntityOptionDescriptionsService,
  ) {}

  async buildEntityComponents(
    entries: EntityComponentEntry[],
  ): Promise<EntityComponents> {
    const resolved = entries.map((entry) => ({
      ...entry,
      label: this.resolveLabel(entry.label),
    }));
    const unique = this.dedupe(resolved);
    if (unique.length <= MAX_BUTTON_ENTRIES) {
      return {
        components: this.buildButtonRows(unique),
        overflowNote: undefined,
      };
    }
    const menus = this.planMenus(unique);
    const rendered = menus.flatMap((menu) => menu.entries);
    const dropped = unique.length - rendered.length;
    return {
      components: this.buildSelectRows(
        menus,
        await this.optionDescriptions.linesFor(rendered),
      ),
      overflowNote:
        dropped > 0
          ? `…and ${this.numberFormatter.count(dropped)} more without a link.`
          : undefined,
    };
  }

  /**
   * The emoji for a destination type, so a consumer that is *not* rendering a
   * component can still show the same type icon — the deepdive fact services
   * prefix their embed headline with it, so the headline matches the button
   * that opened it. Reads the same exhaustive `ENTITY_EMOJI_BY_PREFIX` map the
   * buttons and select-menu options use, so the two can never drift apart.
   */
  getEmojiForPrefix(prefix: ButtonCustomIdPrefix): string {
    return ENTITY_EMOJI_BY_PREFIX[prefix];
  }

  /** Trims a label, substituting `BLANK_LABEL` when nothing is left. */
  private resolveLabel(label: string): string {
    const trimmed = label.trim();
    return trimmed === '' ? BLANK_LABEL : trimmed;
  }

  /**
   * `text` cut to `maxLength` UTF-16 units, ellipsis included, never
   * splitting a surrogate pair: a cut that would keep only a pair's first
   * half drops that half too.
   */
  private fitText(text: string, maxLength: number): string {
    if (text.length <= maxLength) {
      return text;
    }
    let end = maxLength - 1;
    const last = text.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      end -= 1;
    }
    return `${text.slice(0, end)}…`;
  }

  /** Discord rejects duplicate custom ids in one message; keep the first. */
  private dedupe(entries: EntityComponentEntry[]): EntityComponentEntry[] {
    const seen = new Set<string>();
    return entries.filter((entry) => {
      const customId = `${entry.customIdPrefix}${entry.entityId}`;
      if (seen.has(customId)) {
        return false;
      }
      seen.add(customId);
      return true;
    });
  }

  private buildButtonRows(entries: EntityComponentEntry[]): EntityButtonRow[] {
    return this.chunk(entries, MAX_BUTTONS_PER_ROW).map((chunkEntries) => ({
      type: ComponentType.ActionRow as const,
      components: chunkEntries.map((entry) => ({
        type: ComponentType.Button as const,
        style: BUTTON_STYLE_BY_PREFIX[entry.customIdPrefix],
        label: this.fitText(entry.label, MAX_BUTTON_LABEL_LENGTH),
        custom_id: `${entry.customIdPrefix}${entry.entityId}`,
        emoji: { name: ENTITY_EMOJI_BY_PREFIX[entry.customIdPrefix] },
      })),
    }));
  }

  /** One or more menus per prefix group, until the action rows are used up. */
  private planMenus(entries: EntityComponentEntry[]): PlannedMenu[] {
    const menus: PlannedMenu[] = [];
    for (const [prefix, group] of this.groupByPrefix(entries)) {
      const budget = MAX_ACTION_ROWS - menus.length;
      if (budget <= 0) {
        break;
      }
      const chunks = this.chunk(group, MAX_OPTIONS_PER_SELECT).slice(0, budget);
      const placeholder = `Choose ${SELECT_ENTRY_KIND_BY_PREFIX[prefix]}`;
      menus.push(
        ...chunks.map((chunkEntries, index) => ({
          prefix,
          placeholder:
            chunks.length > 1
              ? `${placeholder} (part ${index + 1} of ${chunks.length})`
              : placeholder,
          entries: chunkEntries,
        })),
      );
    }
    return menus;
  }

  private buildSelectRows(
    menus: PlannedMenu[],
    descriptions: EntityOptionDescriptions,
  ): EntitySelectRow[] {
    return menus.map(({ prefix, placeholder, entries }, index) => ({
      type: ComponentType.ActionRow as const,
      components: [
        {
          type: ComponentType.StringSelect as const,
          // Menu index is global to the message, so two prefix groups can
          // never collide on a custom id; the prefix keeps `startsWith`
          // routing in DiscordClientService working unchanged.
          custom_id: `${prefix}${SELECT_MENU_CUSTOM_ID_INFIX}${index}`,
          placeholder,
          options: entries.map((entry) => {
            const description = descriptions.get(prefix)?.get(entry.entityId);
            return {
              label: this.fitText(entry.label, MAX_OPTION_TEXT_LENGTH),
              value: entry.entityId,
              ...(description !== undefined && {
                description: this.fitText(description, MAX_OPTION_TEXT_LENGTH),
              }),
              emoji: { name: ENTITY_EMOJI_BY_PREFIX[prefix] },
            };
          }),
        },
      ],
    }));
  }

  /** Groups entries by routing prefix, preserving first-appearance order. */
  private groupByPrefix(
    entries: EntityComponentEntry[],
  ): Map<ButtonCustomIdPrefix, EntityComponentEntry[]> {
    return Map.groupBy(entries, (entry) => entry.customIdPrefix);
  }

  private chunk<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
      chunks.push(items.slice(index, index + size));
    }
    return chunks;
  }
}
