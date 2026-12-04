import { describe, expect, it } from 'vitest';

import { BACKUP_ALERT_KINDS } from './backup-alert-kinds';

describe('BACKUP_ALERT_KINDS', () => {
  it('describes what failed for each kind', () => {
    expect(BACKUP_ALERT_KINDS.map((kind) => [kind.id, kind.failure])).toEqual([
      [
        'backup',
        'A run of the production database backup workflow (`backup-production.yml`) failed, so no new backup may have been stored.',
      ],
      [
        'verify',
        'A run of the backup verification workflow (`verify-backup.yml`) failed, so the newest backup may not restore.',
      ],
      [
        'stale',
        'A run of the backup freshness check (`check-backup-freshness.yml`) failed: the newest backup is missing or older than the limit, or the check itself could not run.',
      ],
    ]);
  });
});
