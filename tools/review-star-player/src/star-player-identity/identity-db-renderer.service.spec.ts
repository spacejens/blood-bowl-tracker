import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { StarPlayerExternalIdsService } from '../shared/star-player-external-ids.service';
import { StarPlayerIdentityDbRendererService } from './identity-db-renderer.service';

const STAR = {
  positionId: 5,
  positionName: 'Eldril Sidewinder',
  selectedFor: ['Random sample'],
};

async function makeService(
  externalIds: MockProxy<StarPlayerExternalIdsService>,
): Promise<StarPlayerIdentityDbRendererService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      StarPlayerIdentityDbRendererService,
      { provide: StarPlayerExternalIdsService, useValue: externalIds },
      HtmlService,
    ],
  }).compile();
  return moduleRef.get(StarPlayerIdentityDbRendererService);
}

describe('StarPlayerIdentityDbRendererService', () => {
  it('renders the stored row, the star flag and every external id', async () => {
    const externalIds = mock<StarPlayerExternalIdsService>();
    externalIds.allForPosition.mockResolvedValue([
      { systemName: 'Name', externalId: 'Eldril Sidewinder' },
    ]);
    const service = await makeService(externalIds);

    const html = await service.render(STAR);

    expect(html).toContain('Eldril Sidewinder');
    expect(html).toContain('5');
    expect(html).toContain('is_star_player');
    expect(html).toContain('External id (Name)');
  });

  it('says explicitly that cost is not stored', async () => {
    const externalIds = mock<StarPlayerExternalIdsService>();
    externalIds.allForPosition.mockResolvedValue([]);
    const service = await makeService(externalIds);

    const html = await service.render(STAR);

    expect(html).toContain('not stored');
  });

  it('shows a star with no external ids as having none', async () => {
    const externalIds = mock<StarPlayerExternalIdsService>();
    externalIds.allForPosition.mockResolvedValue([]);
    const service = await makeService(externalIds);

    expect(await service.render(STAR)).toContain('none');
  });

  it('renders the exact identity table for a star with several external ids', async () => {
    const externalIds = mock<StarPlayerExternalIdsService>();
    externalIds.allForPosition.mockResolvedValue([
      { systemName: 'Name', externalId: 'Eldril Sidewinder' },
      { systemName: 'BBL', externalId: '126' },
    ]);
    const service = await makeService(externalIds);

    expect(await service.render(STAR)).toBe(
      '<table><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>' +
        '<tr><td>Database id (positions.id)</td><td>5</td></tr>' +
        '<tr><td>Name</td><td>Eldril Sidewinder</td></tr>' +
        '<tr><td>is_star_player</td><td>true</td></tr>' +
        '<tr><td>Cost</td><td>not stored — positions carries no cost column</td></tr>' +
        '<tr><td>External id (Name)</td><td>Eldril Sidewinder</td></tr>' +
        '<tr><td>External id (BBL)</td><td>126</td></tr>' +
        '</tbody></table>',
    );
  });

  it('renders the exact external-id row for a star with none', async () => {
    const externalIds = mock<StarPlayerExternalIdsService>();
    externalIds.allForPosition.mockResolvedValue([]);
    const service = await makeService(externalIds);

    expect(await service.render(STAR)).toContain(
      '<tr><td>External id</td><td>none</td></tr></tbody></table>',
    );
  });
});
