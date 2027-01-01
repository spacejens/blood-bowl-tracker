import { Module } from '@nestjs/common';

import { TeamNameCasingService } from './team-name-casing.service';
import { TeamsService } from './teams.service';

@Module({
  providers: [TeamNameCasingService, TeamsService],
  exports: [TeamsService],
})
export class TeamsModule {}
