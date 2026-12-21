import { DevWorkflowSharedModule } from '@blood-bowl-tracker/dev-workflow-shared';
import { Module } from '@nestjs/common';

import { DatabaseUrlRedactorService } from './database-url-redactor.service';
import { PgClientService } from './pg-client.service';
import { ProductionEnvFileService } from './production-env-file.service';

/**
 * The production secrets reader and the guarded Postgres client tools.
 * `ProductionQueryModule` and `DiscordRestModule` are separate, so only the
 * CLIs that query production or call Discord resolve them.
 */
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
export class ProductionAccessModule {}
