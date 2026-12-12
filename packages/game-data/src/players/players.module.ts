import { GameEventsModule } from '@blood-bowl-tracker/game-events';
import { Module } from '@nestjs/common';

import { PlayerSkillsModule } from '../player-skills/player-skills.module';
import { CharacteristicFormatValidationModule } from '../shared/characteristic-format-validation.module';
import { PlayerCharacteristicsValidationService } from './player-characteristics-validation.service';
import { PlayerLastingInjuryBackfillService } from './player-lasting-injury-backfill.service';
import { PlayerLastingInjuryValidationService } from './player-lasting-injury-validation.service';
import { PlayerStatusEventsService } from './player-status-events.service';
import { PlayersService } from './players.service';

@Module({
  imports: [
    CharacteristicFormatValidationModule,
    GameEventsModule,
    PlayerSkillsModule,
  ],
  providers: [
    PlayersService,
    PlayerCharacteristicsValidationService,
    PlayerLastingInjuryBackfillService,
    PlayerLastingInjuryValidationService,
    PlayerStatusEventsService,
  ],
  exports: [
    PlayersService,
    PlayerStatusEventsService,
    PlayerLastingInjuryBackfillService,
    PlayerCharacteristicsValidationService,
  ],
})
export class PlayersModule {}
