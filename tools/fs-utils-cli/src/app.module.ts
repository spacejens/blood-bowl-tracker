import { DevWorkflowSharedModule } from '@blood-bowl-tracker/dev-workflow-shared';
import { Module } from '@nestjs/common';

import { SyncGitignoredService } from './sync-gitignored/sync-gitignored.service';

@Module({
  imports: [DevWorkflowSharedModule],
  providers: [SyncGitignoredService],
})
export class AppModule {}
