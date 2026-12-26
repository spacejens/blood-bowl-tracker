import type {
  Db,
  ExternalSystem,
  NewExternalSystem,
} from '@blood-bowl-tracker/db';
import { DB, eq, externalSystems } from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

@Injectable()
export class ExternalSystemsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async upsert(
    data: NewExternalSystem,
  ): Promise<{ system: ExternalSystem; created: boolean }> {
    const stored = await this.db
      .select()
      .from(externalSystems)
      .where(eq(externalSystems.name, data.name));
    const existing = stored.at(0);
    if (existing !== undefined) {
      return { system: existing, created: false };
    }

    const inserted = await this.db
      .insert(externalSystems)
      .values(data)
      .returning();
    const system = inserted.at(0);
    if (system === undefined) {
      throw new Error(
        `Insert into external_systems did not return a row for ${data.name}.`,
      );
    }
    return { system, created: true };
  }
}
