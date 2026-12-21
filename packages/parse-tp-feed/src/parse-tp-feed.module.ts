import { Module } from '@nestjs/common';

import { TpFeedAdvancementParserService } from './tp-feed-advancement-parser.service';
import { TpFeedClassifierService } from './tp-feed-classifier.service';
import { TpFeedParserService } from './tp-feed-parser.service';

/**
 * Parsing of the TP feed channel's notifications, shared by the bot's live
 * TP feed and the manual planner's history reader. Pure: no I/O, and its
 * only side effect is a logged warning for a notification it cannot read.
 */
@Module({
  providers: [
    TpFeedAdvancementParserService,
    TpFeedClassifierService,
    TpFeedParserService,
  ],
  exports: [
    TpFeedAdvancementParserService,
    TpFeedClassifierService,
    TpFeedParserService,
  ],
})
export class ParseTpFeedModule {}
