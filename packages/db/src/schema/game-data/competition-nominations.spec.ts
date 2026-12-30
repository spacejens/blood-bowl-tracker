import { NOMINATION_STAGES } from '@blood-bowl-tracker/domain-enums';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import {
  checkSql,
  expectUniqueConstraint,
} from '../../test-helpers/schema-assertions.test-helpers.js';
import {
  competitionNominations,
  competitionNominationsHistory,
  nominationStageEnum,
} from './competition-nominations';

describe('competition_nominations', () => {
  const config = getTableConfig(competitionNominations);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('lives in the game_data schema under its own name', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('competition_nominations');
  });

  it('requires competition_id', () => {
    expect(column('competition_id')?.notNull).toBe(true);
  });

  it('allows one row per competition', () => {
    expectUniqueConstraint(competitionNominations, {
      name: 'competition_nominations_competition_id_unique',
      columns: ['competition_id'],
    });
  });

  it('references competitions', () => {
    const targets = config.foreignKeys.map(
      (fk) => getTableConfig(fk.reference().foreignTable).name,
    );
    expect(targets).toEqual(['competitions']);
  });

  it('requires a stage, with no default', () => {
    expect(column('stage')?.notNull).toBe(true);
    expect(column('stage')?.hasDefault).toBe(false);
  });

  it('uses the shared domain-enums stage list', () => {
    expect(nominationStageEnum.enumName).toBe('nomination_stage');
    expect(nominationStageEnum.enumValues).toEqual(NOMINATION_STAGES);
  });

  it('stores grace_ends_at as a nullable timezone-aware timestamp', () => {
    expect(column('grace_ends_at')?.notNull).toBe(false);
    expect(column('grace_ends_at')?.getSQLType()).toBe(
      'timestamp with time zone',
    );
  });

  it.each([
    'open_announced_at',
    'grace_announced_at',
    'voting_ends_at',
    'revote_ends_at',
    'result_announced_at',
    'leaders_nominated_at',
  ])('stores %s as a nullable timezone-aware timestamp', (name) => {
    expect(column(name)?.notNull).toBe(false);
    expect(column(name)?.getSQLType()).toBe('timestamp with time zone');
  });

  it('stores the re-vote candidates as nullable json', () => {
    expect(column('revote_candidate_player_ids')?.notNull).toBe(false);
    expect(column('revote_candidate_player_ids')?.getSQLType()).toBe('jsonb');
  });

  it('keeps grace_ends_at empty exactly while open', () => {
    expect(
      checkSql(
        competitionNominations,
        'competition_nominations_grace_ends_at_after_open',
      ),
    ).toBe('("stage" = \'open\') = ("grace_ends_at" IS NULL)');
  });

  it('tracks history', () => {
    expect(getTableConfig(competitionNominationsHistory).name).toBe(
      'competition_nominations_history',
    );
  });
});
