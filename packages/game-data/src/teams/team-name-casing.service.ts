import { Injectable } from '@nestjs/common';

const UPPER_CASE_LETTER = /\p{Lu}/v;
const LOWER_CASE_LETTER = /\p{Ll}/v;

/**
 * A letter that starts a word: one not following a letter or a digit, either
 * directly or across an apostrophe, so an apostrophe that opens a word does
 * not stop its capital. A combining mark counts as part of the letter it
 * modifies.
 */
const WORD_START = /(?<![\p{L}\p{M}\p{N}]['’]?)\p{L}/gv;

/**
 * How a newly created team's name is cased. A name written entirely in
 * capitals gets each word capitalised instead; any other name is kept exactly
 * as written. An acronym in an all-caps name cannot be told from a word
 * ("SKF STARS" becomes "Skf Stars"), so a curated manual batch corrects such a
 * name. Pure, with no dependencies.
 */
@Injectable()
export class TeamNameCasingService {
  normalize(name: string): string {
    if (!UPPER_CASE_LETTER.test(name) || LOWER_CASE_LETTER.test(name)) {
      return name;
    }
    return name
      .toLowerCase()
      .replaceAll(WORD_START, (letter) => letter.toUpperCase());
  }
}
