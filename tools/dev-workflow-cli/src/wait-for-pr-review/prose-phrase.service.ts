import { Injectable } from '@nestjs/common';

/** A fenced code block: three backticks, any content, three backticks. */
export const FENCED_CODE_BLOCK = /```[\s\S]*?```/gv;
/** An inline code span: a backtick, no-backtick content, a backtick. */
export const INLINE_CODE_SPAN = /`[^`]*`/gv;

/**
 * The stricter TypeScript re-check every CodeRabbit wording match gets after
 * jq's coarse first pass. Pure and dependency-free.
 */
@Injectable()
export class ProsePhraseService {
  /**
   * Strips fenced code blocks and inline code spans before testing for a
   * phrase — every CodeRabbit notice matched here is prose, not code, so this
   * narrows matching without weakening real detection. Without it, a comment
   * that echoes a branch name containing "rate-limit" inside an inline code
   * span would false-positive.
   */
  hasProsePhrase(text: string, phrase: RegExp): boolean {
    const prose = text
      .replace(FENCED_CODE_BLOCK, '')
      .replace(INLINE_CODE_SPAN, '');
    return phrase.test(prose);
  }
}
