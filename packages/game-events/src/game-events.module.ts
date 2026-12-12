import { Module } from '@nestjs/common';

import { GameEventOriginContextService } from './game-event-origin-context.service';
import { GameEventParserService } from './game-event-parser.service';
import { GameEventPublisherService } from './game-event-publisher.service';

/**
 * Publishing game events and setting their origin. Needs packages/db's
 * `DB`, which the host app's `@Global()` `DbModule` supplies.
 */
@Module({
  providers: [
    GameEventPublisherService,
    GameEventOriginContextService,
    GameEventParserService,
  ],
  exports: [
    GameEventPublisherService,
    GameEventOriginContextService,
    GameEventParserService,
  ],
})
export class GameEventsModule {}
