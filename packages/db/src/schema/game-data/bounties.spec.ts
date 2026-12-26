import { defined } from '@blood-bowl-tracker/test-support';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { checkSql } from '../../test-helpers/schema-assertions.test-helpers.js';
import { bounties, bountiesHistory, bountyOutcomeEnum } from './bounties';
import { bountyExternalIds } from './bounties-external-ids';

describe('bounties', () => {
  const config = getTableConfig(bounties);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('lives in the game_data schema under its own name', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('bounties');
  });

  it.each(['player_id', 'amount', 'reason', 'outcome'])(
    'requires %s',
    (name) => {
      expect(column(name)?.notNull).toBe(true);
    },
  );

  it.each([
    'paying_team_era_id',
    'settled_at',
    'claiming_team_era_id',
    'claiming_player_id',
    'claiming_match_id',
    'announcement_message_id',
    'settlement_message_id',
  ])('leaves %s nullable', (name) => {
    expect(column(name)?.notNull).toBe(false);
  });

  it('leaves paying_team_era_id nullable in the history table too', () => {
    const historyColumn = getTableConfig(bountiesHistory).columns.find(
      (c) => c.name === 'paying_team_era_id',
    );
    expect(historyColumn?.notNull).toBe(false);
  });

  it('defaults outcome to active', () => {
    expect(column('outcome')?.default).toBe('active');
  });

  it('stores settled_at as a timezone-aware timestamp', () => {
    expect(column('settled_at')?.getSQLType()).toBe('timestamp with time zone');
  });

  it('stores the announcement message id as a varchar', () => {
    expect(column('announcement_message_id')?.getSQLType()).toBe('varchar(32)');
  });

  it('stores the settlement message id as a varchar', () => {
    expect(column('settlement_message_id')?.getSQLType()).toBe('varchar(32)');
  });

  it('uses the shared domain-enums outcome list', () => {
    expect(bountyOutcomeEnum.enumName).toBe('bounty_outcome');
    expect(bountyOutcomeEnum.enumValues).toEqual([
      'active',
      'claimed',
      'killed',
      'escaped_retired',
      'escaped_era_ended',
      'removed',
    ]);
  });

  it('lets one player carry any number of bounties', () => {
    expect(config.uniqueConstraints).toEqual([]);
  });

  it('references players, team eras and matches', () => {
    const targets = config.foreignKeys
      .map((fk) => {
        const ref = fk.reference();
        return `${defined(ref.columns[0]).name}->${getTableConfig(ref.foreignTable).name}`;
      })
      .sort();
    expect(targets).toEqual([
      'claiming_match_id->matches',
      'claiming_player_id->players',
      'claiming_team_era_id->team_eras',
      'paying_team_era_id->team_eras',
      'player_id->players',
    ]);
  });

  it('tracks history', () => {
    expect(getTableConfig(bountiesHistory).name).toBe('bounties_history');
  });

  describe('check constraints', () => {
    it('declares exactly the four bounty checks', () => {
      expect(config.checks.map((c) => c.name).sort()).toEqual([
        'bounties_amount_positive',
        'bounties_claimed_has_team',
        'bounties_claiming_only_when_claimed',
        'bounties_settled_at_iff_settled',
      ]);
    });

    it('requires a positive amount', () => {
      expect(checkSql(bounties, 'bounties_amount_positive')).toBe(
        '"amount" > 0',
      );
    });

    it('sets settled_at exactly when the bounty is no longer active', () => {
      expect(checkSql(bounties, 'bounties_settled_at_iff_settled')).toBe(
        '("outcome" = \'active\' AND "settled_at" IS NULL) OR ("outcome" <> \'active\' AND "settled_at" IS NOT NULL)',
      );
    });

    it('keeps the claiming columns empty unless claimed', () => {
      expect(checkSql(bounties, 'bounties_claiming_only_when_claimed')).toBe(
        '"outcome" = \'claimed\' OR ("claiming_team_era_id" IS NULL AND "claiming_player_id" IS NULL AND "claiming_match_id" IS NULL)',
      );
    });

    it('requires a claiming team era on a claimed bounty', () => {
      expect(checkSql(bounties, 'bounties_claimed_has_team')).toBe(
        '"outcome" <> \'claimed\' OR "claiming_team_era_id" IS NOT NULL',
      );
    });
  });
});

describe('bounties_external_ids', () => {
  it('keys external ids by bounty_id', () => {
    const config = getTableConfig(bountyExternalIds);
    expect(config.name).toBe('bounties_external_ids');
    expect(config.columns.map((c) => c.name)).toContain('bounty_id');
  });
});
