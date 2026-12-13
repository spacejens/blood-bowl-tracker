import { CompetitionsImportService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import type { ProcessContext } from '../references/process-context';
import { ReferenceResolverService } from '../references/reference-resolver.service';

@Injectable()
export class CompetitionsProcessor {
  constructor(
    private readonly competitionsImport: CompetitionsImportService,
    private readonly refResolver: ReferenceResolverService,
  ) {}

  /**
   * Upsert every declared competition. An entry that names an era has it
   * resolved against the database through the API's resolve procedure; an
   * entry that omits one passes `eraId: undefined` through, so the upsert
   * leaves the competition's stored era alone — which is what a rename-only
   * entry wants. The same applies to an entry's named competition group, an
   * explicit external-id pair resolved the same way: an unknown group skips
   * the entry, while an omitted
   * one passes `competitionGroupId: undefined` through. `startDate`/`endDate`
   * pass straight through for the same reason: an entry that creates the
   * competition row (as batch 001 does) normally supplies a
   * startDate (the column is nullable only for a competition not started
   * yet), while a rename-only entry omits both and leaves the stored dates
   * alone.
   * `teamEraIds` is always `[]`: manual data never declares competition/team
   * links, and the API's team-era sync is additive (it never removes existing
   * links), so an empty list leaves the competition's imported teams untouched.
   */
  async process(ctx: ProcessContext): Promise<number> {
    let imported = 0;
    for (const entry of ctx.data.competitions) {
      const era = await this.refResolver.resolveOptionalRef({
        ref: entry.era,
        systemIds: ctx.systemIds,
        errors: ctx.errors,
        item: entry,
        label: `Cannot import competition "${entry.name ?? entry.externalIds[0].id}"`,
        kind: 'era',
      });
      if (!era.ok) {
        continue;
      }
      const group = await this.refResolver.resolveOptionalRef({
        ref: entry.competitionGroup,
        systemIds: ctx.systemIds,
        errors: ctx.errors,
        item: entry,
        label: `Cannot import competition "${entry.name ?? entry.externalIds[0].id}"`,
        kind: 'competitionGroup',
      });
      if (!group.ok) {
        continue;
      }
      const upserted = await this.competitionsImport.upsertCompetitionResult(
        {
          name: entry.name,
          // Names are curated here; the source importers only ever set one
          // when they create the row.
          renameExisting: true,
          type: entry.type,
          eraId: era.id,
          startDate: entry.startDate,
          endDate: entry.endDate,
          competitionGroupId: group.id,
          teamEraIds: [],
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
