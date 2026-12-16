import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { teamEraExternalIds } from './team-eras-external-ids';

describe('team_eras_external_ids', () => {
  it('lives in game_data with an owner column referencing team_eras', () => {
    const config = getTableConfig(teamEraExternalIds);
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('team_eras_external_ids');
    expect(teamEraExternalIds.teamEraId.name).toBe('team_era_id');
    expect(teamEraExternalIds.teamEraId.notNull).toBe(true);
    const fkTargets = config.foreignKeys.map(
      (fk) => getTableConfig(fk.reference().foreignTable).name,
    );
    expect(fkTargets).toEqual(
      expect.arrayContaining(['team_eras', 'external_systems']),
    );
  });

  it('is unique on (external_system_id, external_id)', () => {
    expectUniqueConstraint(teamEraExternalIds, {
      name: 'team_eras_external_ids_external_system_id_external_id_unique',
      columns: ['external_system_id', 'external_id'],
    });
  });
});
