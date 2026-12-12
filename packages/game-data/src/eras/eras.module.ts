import { GameEventsModule } from '@blood-bowl-tracker/game-events';
import { Module } from '@nestjs/common';

import { EraEndEventsService } from './era-end-events.service';
import { ErasService } from './eras.service';

@Module({
  imports: [GameEventsModule],
  providers: [ErasService, EraEndEventsService],
  exports: [ErasService, EraEndEventsService],
})
export class ErasModule {}
