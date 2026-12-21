import { Module } from '@nestjs/common';

import { ProductionAccessModule } from './production-access.module';
import { RunProductionQueryService } from './run-production-query.service';

/**
 * The read-only production query runner, for the CLIs that query
 * production. Kept out of `ProductionAccessModule`, so only those CLIs
 * resolve it.
 */
@Module({
  imports: [ProductionAccessModule],
  providers: [RunProductionQueryService],
  exports: [RunProductionQueryService],
})
export class ProductionQueryModule {}
