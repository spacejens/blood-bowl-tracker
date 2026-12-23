import { beforeEach, describe, expect, it } from 'vitest';

import {
  INSIGHTS_BUTTON_COMPETITION_NOT_FOUND_MESSAGE,
  INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE,
  INSIGHTS_BUTTON_LEAGUE_NOT_FOUND_MESSAGE,
} from '../error-messages';
import type { MakeServiceResult } from './insights-command.service.test-helpers';
import { makeService } from './insights-command.service.test-helpers';

describe('InsightsCommandService — resolving a scope from an id', () => {
  let harness: MakeServiceResult;

  beforeEach(async () => {
    harness = await makeService();
  });

  it('resolves nothing to an unscoped result when no default league is configured', async () => {
    const { service } = harness;
    await expect(service.resolveScopeById(undefined)).resolves.toEqual({
      kind: 'ok',
      resolved: {},
    });
  });

  it('resolves an explicit all-leagues token without a lookup', async () => {
    const { service, leagues } = harness;
    await expect(service.resolveScopeById({ kind: 'all' })).resolves.toEqual({
      kind: 'ok',
      resolved: { allLeagues: true },
    });
    expect(leagues.findById).not.toHaveBeenCalled();
  });

  it('resolves a league id to its name', async () => {
    const { service, leagues } = harness;
    leagues.findById.mockResolvedValue({ id: 5, name: 'GBBL' });
    await expect(
      service.resolveScopeById({ kind: 'league', id: 5 }),
    ).resolves.toEqual({
      kind: 'ok',
      resolved: { league: { id: 5, name: 'GBBL' } },
    });
    expect(leagues.findById).toHaveBeenCalledWith(5);
  });

  it('reports a league that no longer exists', async () => {
    const { service } = harness;
    await expect(
      service.resolveScopeById({ kind: 'league', id: 5 }),
    ).resolves.toEqual({
      kind: 'error',
      message: INSIGHTS_BUTTON_LEAGUE_NOT_FOUND_MESSAGE,
    });
  });

  it('resolves an era id to its name', async () => {
    const { service, eras } = harness;
    eras.findById.mockResolvedValue({
      id: 12,
      name: 'Era Twelve',
      startDate: '2020-01-01',
      endDate: null,
    });
    await expect(
      service.resolveScopeById({ kind: 'era', id: 12 }),
    ).resolves.toEqual({
      kind: 'ok',
      resolved: {
        era: {
          id: 12,
          name: 'Era Twelve',
          startDate: '2020-01-01',
          endDate: null,
        },
      },
    });
  });

  it('reports an era that no longer exists', async () => {
    const { service } = harness;
    await expect(
      service.resolveScopeById({ kind: 'era', id: 12 }),
    ).resolves.toEqual({
      kind: 'error',
      message: INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE,
    });
  });

  it('resolves a competition id to its name', async () => {
    const { service, competitions } = harness;
    competitions.findById.mockResolvedValue({
      id: 7,
      name: 'Spike Cup',
      type: 'cup',
      eraId: 1,
      startDate: '2023-10-01',
      endDate: '2023-10-02',
    });
    await expect(
      service.resolveScopeById({ kind: 'competition', id: 7 }),
    ).resolves.toEqual({
      kind: 'ok',
      resolved: {
        competition: {
          id: 7,
          name: 'Spike Cup',
          type: 'cup',
          eraId: 1,
          startDate: '2023-10-01',
          endDate: '2023-10-02',
        },
      },
    });
  });

  it('reports a competition that no longer exists', async () => {
    const { service } = harness;
    await expect(
      service.resolveScopeById({ kind: 'competition', id: 7 }),
    ).resolves.toEqual({
      kind: 'error',
      message: INSIGHTS_BUTTON_COMPETITION_NOT_FOUND_MESSAGE,
    });
  });

  it('labels a match category without any lookup that can fail', async () => {
    const { service, categoryLabel, leagues, eras, competitions } = harness;
    await expect(
      service.resolveScopeById({ kind: 'matchCategory', value: 'cup_final' }),
    ).resolves.toEqual({
      kind: 'ok',
      resolved: {
        matchCategory: { value: 'cup_final', label: 'Label for cup_final' },
      },
    });
    expect(categoryLabel.label).toHaveBeenCalledWith('cup_final');
    expect(leagues.findById).not.toHaveBeenCalled();
    expect(eras.findById).not.toHaveBeenCalled();
    expect(competitions.findById).not.toHaveBeenCalled();
  });
});
