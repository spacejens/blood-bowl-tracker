import { SkillsImportService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import type { ProcessContext } from '../references/process-context';
import { ReferenceResolverService } from '../references/reference-resolver.service';

/**
 * Upserts the curated `skills` entries, the same way RulesSetsProcessor
 * upserts rules sets. Besides skills no source importer produces, a skill
 * that a curated category row references needs an entry, so the reference
 * resolves before any source importer has run; BBL and TP land on the same row
 * via the same "Name" external id.
 */
@Injectable()
export class SkillsProcessor {
  constructor(
    private readonly skillsImport: SkillsImportService,
    private readonly refResolver: ReferenceResolverService,
  ) {}

  async process(ctx: ProcessContext): Promise<number> {
    let imported = 0;
    for (const entry of ctx.data.skills) {
      const upserted = await this.skillsImport.upsert(
        {
          name: entry.name,
          // Names are curated here; the source importers only ever set one
          // when they create the row.
          renameExisting: true,
          externalIds: this.refResolver.toExternalIds(
            entry.externalIds,
            ctx.systemIds,
          ),
        },
        ctx.errors,
      );
      if (upserted) {
        imported += 1;
      }
    }
    return imported;
  }
}
