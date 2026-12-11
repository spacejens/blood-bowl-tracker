import { GameEventsModule } from '@blood-bowl-tracker/game-events';
import { Module } from '@nestjs/common';

import { SppModule } from '../spp/spp.module';
import { MatchEventsService } from './match-events.service';
import { PlayerKilledEventsService } from './player-killed-events.service';

@Module({
  imports: [GameEventsModule, SppModule],
  providers: [MatchEventsService, PlayerKilledEventsService],
  exports: [MatchEventsService],
})
export class MatchEventsModule {}
