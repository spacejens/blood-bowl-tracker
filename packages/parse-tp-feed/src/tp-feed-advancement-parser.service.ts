import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

import type {
  TpFeedAdvancementCategory,
  TpFeedAdvancementGain,
  TpFeedAdvancementParseResult,
  TpFeedAdvancementSelection,
  TpFeedCharacteristic,
  TpFeedPlayerLine,
} from './tp-feed-advancement';
import type { TpFeedEmbedLike } from './tp-feed-embed';

/** `` `#10` Helmut Cool *(Imperial Thrower)* `` */
const PLAYER_LINE_PATTERN =
  /^`#(?<number>[^`]+)`\s+(?<name>.+?)\s+\*\((?<position>[^\)]+)\)\*$/v;

/** "Random Primary Wrestle ★3", "Primary Block ★16" (collapsed value text). */
const VALUE_PATTERN =
  /^(?:Random\s+)?(?<category>Primary|Secondary|Characteristics)\s+(?<gain>.+?)\s+★(?<spp>\d+)$/v;

/** "+1 AG": a signed delta, then one of the shared characteristic codes. */
const CHARACTERISTIC_PATTERN = new RegExp(
  String.raw`^(?<delta>[+\-]\d+)\s+(?<characteristic>${PLAYER_CHARACTERISTICS.join('|')})$`,
  'v',
);

const CATEGORIES: Readonly<Record<string, TpFeedAdvancementCategory>> = {
  Primary: 'primary',
  Secondary: 'secondary',
  Characteristics: 'characteristics',
};

/** What the value text says, each part undefined when it was not understood. */
interface ValueParts {
  readonly selection: TpFeedAdvancementSelection | undefined;
  readonly category: TpFeedAdvancementCategory | undefined;
  readonly gain: TpFeedAdvancementGain | undefined;
  readonly sppCost: number | undefined;
}

const UNKNOWN_VALUE: ValueParts = {
  selection: undefined,
  category: undefined,
  gain: undefined,
  sppCost: undefined,
};

/**
 * Reads one TP `New skill/characteristic` embed. Pure and non-throwing:
 * a missing part fails the parse naming the part, and a value whose wording
 * is not understood still parses with the parts it could not read left
 * undefined, so each caller decides how tolerant to be.
 */
@Injectable()
export class TpFeedAdvancementParserService {
  parse(embed: TpFeedEmbedLike): TpFeedAdvancementParseResult {
    const field = embed.fields?.at(0);
    const player = this.parsePlayerLine(field?.name);
    if (!player) return { ok: false, failedField: 'player field' };
    const teamName = embed.footer?.text;
    if (!teamName) return { ok: false, failedField: 'footer.text' };
    const rosterLink = embed.author?.url;
    if (!rosterLink) return { ok: false, failedField: 'author.url' };
    const rawValue = field?.value ?? '';
    const valueText = this.collapse(rawValue);
    if (!valueText) return { ok: false, failedField: 'field value' };
    return {
      ok: true,
      advancement: {
        ...player,
        teamName,
        rosterLink,
        ...this.parseValue(valueText),
        valueText,
        rawValue,
      },
    };
  }

  parsePlayerLine(name: string | undefined): TpFeedPlayerLine | undefined {
    const groups = name ? PLAYER_LINE_PATTERN.exec(name)?.groups : undefined;
    const { number, name: playerName, position } = groups ?? {};
    if (
      number === undefined ||
      playerName === undefined ||
      position === undefined
    ) {
      return undefined;
    }
    return { playerNumber: number, playerName, position };
  }

  /**
   * `` "Random Primary ` Guard ` ` ★8 `" `` → "Random Primary Guard ★8".
   * Backticks become spaces (rather than being deleted) so the words they
   * separate do not run together, and the result's whitespace is collapsed.
   */
  private collapse(value: string): string {
    return value.replaceAll('`', ' ').replace(/\s+/gv, ' ').trim();
  }

  private parseValue(valueText: string): ValueParts {
    const groups = VALUE_PATTERN.exec(valueText)?.groups;
    const { category: label, gain, spp } = groups ?? {};
    if (label === undefined || gain === undefined || spp === undefined) {
      return UNKNOWN_VALUE;
    }
    const category = CATEGORIES[label];
    if (category === undefined) return UNKNOWN_VALUE;
    return {
      selection: valueText.startsWith('Random ') ? 'random' : 'chosen',
      category,
      gain: this.parseGain(category, gain),
      sppCost: Number(spp),
    };
  }

  private parseGain(
    category: TpFeedAdvancementCategory,
    gainText: string,
  ): TpFeedAdvancementGain | undefined {
    if (category !== 'characteristics') return { skill: gainText };
    const groups = CHARACTERISTIC_PATTERN.exec(gainText)?.groups;
    const { characteristic, delta } = groups ?? {};
    if (characteristic === undefined || delta === undefined) return undefined;
    return {
      characteristic: characteristic as TpFeedCharacteristic,
      delta: Number(delta),
    };
  }
}
