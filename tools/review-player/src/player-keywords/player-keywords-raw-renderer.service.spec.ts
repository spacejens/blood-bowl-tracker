import { DB } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import {
  ExternalSystemLookupService,
  HtmlService,
} from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { SampledPlayer } from '../shared/review.types';
import { ManualRawKeywordsService } from '../source/manual-raw-keywords.service';
import type { TpRawPlayerAggregate } from '../source/tp-raw-player-index.service';
import { TpRawPlayerIndexService } from '../source/tp-raw-player-index.service';
import { PlayerKeywordsRawRendererService } from './player-keywords-raw-renderer.service';

const player: SampledPlayer = {
  source: 'tp',
  playerId: 42,
  externalId: '2477481',
  playerName: 'Hubert Hårdråde',
  teamName: 'Reikland Reavers',
  positionName: 'Blitzer',
  eraName: 'Fourth Era',
  selectedFor: ['Random sample'],
};

const bblPlayer: SampledPlayer = {
  ...player,
  source: 'bbl',
  externalId: 'bbl-pid-9001',
};

function aggregate(
  overrides: Partial<TpRawPlayerAggregate> = {},
): TpRawPlayerAggregate {
  return {
    lineUpId: 2477481,
    name: 'Hubert Hårdråde',
    position: 'Blitzer',
    totalStarPlayerPoints: 0,
    starPointsFromEvents: 0,
    eventCounts: new Map(),
    matchCount: 1,
    move: undefined,
    strength: undefined,
    agility: undefined,
    passing: undefined,
    armour: undefined,
    nigglingInjuries: undefined,
    canPlayNextGame: undefined,
    templateMove: undefined,
    templateStrength: undefined,
    templateAgility: undefined,
    templatePassing: undefined,
    templateArmour: undefined,
    templateKeywordCodes: undefined,
    templatePositionTypes: undefined,
    templateIsBigGuy: undefined,
    reportedReductions: undefined,
    rosterStatus: undefined,
    matchStatus: undefined,
    ...overrides,
  };
}

describe('PlayerKeywordsRawRendererService', () => {
  let service: PlayerKeywordsRawRendererService;
  let index: MockProxy<TpRawPlayerIndexService>;
  let manual: MockProxy<ManualRawKeywordsService>;
  let externalSystems: MockProxy<ExternalSystemLookupService>;

  async function makeService(dbRows: unknown[][] = []) {
    index = mock<TpRawPlayerIndexService>();
    manual = mock<ManualRawKeywordsService>();
    manual.all.mockResolvedValue([]);
    externalSystems = mock<ExternalSystemLookupService>();
    externalSystems.getSystemId.mockResolvedValue(9);
    const dbResult = mockDb(...dbRows);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerKeywordsRawRendererService,
        { provide: TpRawPlayerIndexService, useValue: index },
        { provide: ManualRawKeywordsService, useValue: manual },
        { provide: ExternalSystemLookupService, useValue: externalSystems },
        { provide: DB, useValue: dbResult.db },
        HtmlService,
      ],
    }).compile();
    service = moduleRef.get(PlayerKeywordsRawRendererService);
  }

  beforeEach(async () => {
    await makeService();
  });

  it('renders the template keyword codes with their curated names', async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({ templateKeywordCodes: [111, 110] }),
    );
    manual.all.mockResolvedValue([
      { name: 'Goblin', kind: 'species', code: '111' },
      { name: 'Undead', kind: 'species', code: '110' },
      { name: 'Big Guy', kind: 'positional', code: undefined },
    ]);

    const html = await service.render(player);

    expect(html).toBe(
      '<table><thead><tr><th>Source</th><th>TP keyword codes</th>' +
        '<th>positionTypes</th><th>isBigGuy</th></tr></thead><tbody>' +
        '<tr><td>Template</td><td>Goblin (111), Undead (110)</td>' +
        '<td>none</td><td>no</td></tr></tbody></table>\n' +
        '<h5>Manual curation</h5>' +
        '<table><thead><tr><th>Keyword</th><th>Kind</th><th>TP code</th>' +
        '</tr></thead><tbody>' +
        '<tr><td>Goblin</td><td>species</td><td>111</td></tr>' +
        '<tr><td>Undead</td><td>species</td><td>110</td></tr>' +
        '<tr><td>Big Guy</td><td>positional</td><td>none</td></tr>' +
        '</tbody></table>',
    );
  });

  it('highlights a code no curated keyword carries', async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({ templateKeywordCodes: [777] }),
    );

    const html = await service.render(player);

    expect(html).toContain(
      '<tr class="mismatch"><td>Template</td>' +
        '<td class="mismatch-cell">777 — not curated</td>' +
        '<td>none</td><td>no</td></tr>',
    );
  });

  it('notes that no downloaded roster file carries this player', async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({ templateKeywordCodes: undefined }),
    );

    const html = await service.render(player);

    expect(html).toBe(
      '<p class="note">No downloaded TP roster file carries this player.</p>',
    );
  });

  it('notes no roster file when the line-up appears in no match file at all', async () => {
    index.aggregateFor.mockResolvedValue(undefined);

    const html = await service.render(player);

    expect(html).toBe(
      '<p class="note">No downloaded TP roster file carries this player.</p>',
    );
  });

  it('shows "none" for a player whose template carries no codes', async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({ templateKeywordCodes: [] }),
    );

    const html = await service.render(player);

    expect(html).toContain(
      '<tr><td>Template</td><td>none</td><td>none</td><td>no</td></tr>',
    );
  });

  it("shows the template's raw positionTypes value and isBigGuy flag", async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({
        templateKeywordCodes: [104, 1, 2],
        templatePositionTypes: 3,
        templateIsBigGuy: false,
      }),
    );
    manual.all.mockResolvedValue([
      { name: 'Skaven', kind: 'species', code: '104' },
      { name: 'Lineman', kind: 'positional', code: '1' },
      { name: 'Runner', kind: 'positional', code: '2' },
    ]);

    const html = await service.render(player);

    expect(html).toContain(
      '<tr><td>Template</td>' +
        '<td>Skaven (104), Lineman (1), Runner (2)</td>' +
        '<td>3</td><td>no</td></tr>',
    );
    expect(html).not.toContain('class="mismatch"');
  });

  it("shows 'yes' for a template TP flags isBigGuy true", async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({
        templateKeywordCodes: [113, 134],
        templatePositionTypes: undefined,
        templateIsBigGuy: true,
      }),
    );
    manual.all.mockResolvedValue([
      { name: 'Ogre', kind: 'species', code: '113' },
      { name: 'Big Guy', kind: 'positional', code: '134' },
    ]);

    const html = await service.render(player);

    expect(html).toContain(
      '<tr><td>Template</td><td>Ogre (113), Big Guy (134)</td>' +
        '<td>none</td><td>yes</td></tr>',
    );
  });

  it('shows no raw positional values for a template TP carries none for', async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({
        templateKeywordCodes: [],
        templatePositionTypes: undefined,
        templateIsBigGuy: undefined,
      }),
    );

    const html = await service.render(player);

    expect(html).toContain(
      '<tr><td>Template</td><td>none</td><td>none</td><td>no</td></tr>',
    );
  });

  it('renders no manual-curation section when the catalogue is empty', async () => {
    index.aggregateFor.mockResolvedValue(
      aggregate({ templateKeywordCodes: [] }),
    );

    const html = await service.render(player);

    expect(html).not.toContain('Manual curation');
    expect(html.endsWith('</table>')).toBe(true);
  });

  it("resolves a BBL-sourced player's tourplay.net external id before querying TP", async () => {
    await makeService([[{ externalId: '2477481' }]]);
    index.aggregateFor.mockResolvedValue(
      aggregate({ templateKeywordCodes: [111] }),
    );
    manual.all.mockResolvedValue([
      { name: 'Goblin', kind: 'species', code: '111' },
    ]);

    const html = await service.render(bblPlayer);

    expect(externalSystems.getSystemId).toHaveBeenCalledWith('tp');
    expect(index.aggregateFor).toHaveBeenCalledWith('2477481');
    expect(html).toContain('Goblin (111)');
  });

  it('notes no roster file for a BBL-sourced player with no resolved TP id', async () => {
    await makeService([[]]);

    const html = await service.render(bblPlayer);

    expect(index.aggregateFor).not.toHaveBeenCalled();
    expect(html).toBe(
      '<p class="note">No downloaded TP roster file carries this player.</p>',
    );
  });
});
