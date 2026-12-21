import { DevWorkflowSharedModule } from '@blood-bowl-tracker/dev-workflow-shared';
import { Module } from '@nestjs/common';

import { DatabaseUrlRedactorService } from './database-url-redactor.service';
import { PgClientService } from './pg-client.service';
import { ProductionEnvFileService } from './production-env-file.service';

@Module({
  imports: [DevWorkflowSharedModule],
  providers: [
    DatabaseUrlRedactorService,
    PgClientService,
    ProductionEnvFileService,
  ],
  exports: [
    DatabaseUrlRedactorService,
    PgClientService,
    ProductionEnvFileService,
  ],
})
export class CliSharedModule {}
