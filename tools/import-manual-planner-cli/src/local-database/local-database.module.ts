import { DevWorkflowSharedModule } from '@blood-bowl-tracker/dev-workflow-shared';
import { Global, Module } from '@nestjs/common';

import {
  LOCAL_DATABASE_ENV,
  LocalDatabaseUrlService,
} from './local-database-url.service';

/**
 * Global so DbModule.forRootAsync's URL factory can inject
 * LocalDatabaseUrlService from its own module.
 */
@Global()
@Module({
  imports: [DevWorkflowSharedModule],
  providers: [
    { provide: LOCAL_DATABASE_ENV, useValue: process.env },
    LocalDatabaseUrlService,
  ],
  exports: [LocalDatabaseUrlService],
})
export class LocalDatabaseModule {}
