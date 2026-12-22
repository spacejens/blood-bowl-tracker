import { Injectable } from '@nestjs/common';

import { TP_FEED_ADVANCEMENT_AUTHOR } from './tp-feed-embed';
import type { TpFeedClassification } from './tp-feed-event';
import type { TpFeedMessageInput } from './tp-feed-message-input';

/**
 * Decides what kind of TP (tourplay.net) feed message a message is, from its
 * webhook origin, embed title and embed author alone. The single place this
 * decision is made: `TpFeedParserService` parses by it, and tools that only
 * need one kind ask it directly. Pure, with no logging: the parser warns
 * about what it cannot read.
 */
@Injectable()
export class TpFeedClassifierService {
  classify(message: TpFeedMessageInput): TpFeedClassification {
    const embed = message.embed;
    if (!message.fromWebhook || !embed) {
      return 'not-a-notification';
    }
    const title = embed.title ?? '';
    const authorName = embed.author?.name ?? '';
    if (title.startsWith(':football:') && title.includes('Start of match')) {
      return 'match-start';
    }
    if (
      title.startsWith(':checkered_flag:') &&
      title.includes('End of the match')
    ) {
      return 'match-end';
    }
    if (title.startsWith(':trophy:') && title.includes('Award')) {
      return 'competition-trophy';
    }
    if (title.includes('Match scheduled')) {
      return 'match-scheduled';
    }
    // Recognised and ignored. "Match Event" is the shared author name of
    // every in-match event (MVP, casualty, touchdown, ...), distinguished
    // only by icon and value text; the feed imports no in-match event.
    // "Registration confirmed" is a coach registering for a competition: it
    // names no team, roster or match, so there is nothing to import from it.
    if (
      title.includes('Registration confirmed') ||
      authorName === 'Match Event'
    ) {
      return 'ignored';
    }
    if (title.startsWith(':loudspeaker:')) {
      return 'competition-news';
    }
    if (authorName === TP_FEED_ADVANCEMENT_AUTHOR) {
      return 'new-skill-or-characteristic';
    }
    // "Hired Journeyman" is a player created during a match by a special rule
    // and then kept; for our purposes it is an ordinary hire.
    if (authorName === 'Hired' || authorName === 'Hired Journeyman') {
      return 'hired';
    }
    if (authorName === 'Fired') {
      return 'fired';
    }
    if (authorName === 'Temporarily retired') {
      return 'temporarily-retired';
    }
    return 'unrecognized';
  }
}
