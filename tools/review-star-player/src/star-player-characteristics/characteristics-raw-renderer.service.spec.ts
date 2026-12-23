import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { StarPlayerExternalIdsService } from '../shared/star-player-external-ids.service';
import { StarPlayerNameMatcherService } from '../shared/star-player-name-matcher.service';
import { StarSourceLookupService } from '../shared/star-source-lookup.service';
import { ManualRawDataService } from '../source/manual-raw-data.service';
import { StarPlayerCharacteristicsRawRendererService } from './characteristics-raw-renderer.service';

const STAR = {
  positionId: 5,
  positionName: 'Eldril Sidewinder',
  selectedFor: ['Random sample'],
};

interface Deps {
  externalIds: MockProxy<StarPlayerExternalIdsService>;
  lookup: MockProxy<StarSourceLookupService>;
  manual: MockProxy<ManualRawDataService>;
}

function deps(): Deps {
  const externalIds = mock<StarPlayerExternalIdsService>();
  externalIds.allForPosition.mockResolvedValue([]);
  const lookup = mock<StarSourceLookupService>();
  lookup.bblStarFor.mockResolvedValue({
    star: undefined,
    notFoundNote:
      'no BBL page found for "Eldril Sidewinder" (no BBL typID recorded)',
  });
  lookup.tpStarsFor.mockResolvedValue({
    stars: [],
    notFoundNote: 'no TP entry found for spelling(s) Eldril Sidewinder',
  });
  const manual = mock<ManualRawDataService>();
  manual.characteristics.mockResolvedValue([]);
  return { externalIds, lookup, manual };
}

async function makeService(
  overrides: Deps,
): Promise<StarPlayerCharacteristicsRawRendererService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      StarPlayerCharacteristicsRawRendererService,
      {
        provide: StarPlayerExternalIdsService,
        useValue: overrides.externalIds,
      },
      { provide: StarSourceLookupService, useValue: overrides.lookup },
      { provide: ManualRawDataService, useValue: overrides.manual },
      StarPlayerNameMatcherService,
      HtmlService,
    ],
  }).compile();
  return moduleRef.get(StarPlayerCharacteristicsRawRendererService);
}

const tr = (...cells: string[]): string =>
  `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;

const mismatchTr = (...cells: string[]): string =>
  `<tr class="mismatch">${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;

const table = (headers: readonly string[], ...rows: string[]): string =>
  `<table><thead><tr>${headers.map((header) => `<th>${header}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;

const RULES_SET_HEADERS = ['Rules set', ...PLAYER_CHARACTERISTICS];

const MANUAL_STATS = {
  rulesSet: { system: 'Name', id: 'BB2020' },
  move: 6,
  strength: 3,
  agility: 3,
  passing: undefined,
  armour: 9,
};

describe('StarPlayerCharacteristicsRawRendererService', () => {
  it('highlights BBL and TP as not found when neither source carries the star', async () => {
    const service = await makeService(deps());

    const html = await service.render(STAR);

    expect(html).toContain('no BBL page found for');
    expect(html).toContain('no TP entry found for spelling(s)');
    expect(html).toContain('class="mismatch"');
  });

  it('labels the BBL and TP sub-sections with the characteristics aspect', async () => {
    const service = await makeService(deps());

    const html = await service.render(STAR);

    expect(html).toContain(
      '<h5>Characteristics — BBL (current page values)</h5>',
    );
    expect(html).toContain('<h5>Characteristics — TP</h5>');
  });

  it("renders BBL's stat line with its +-suffixed values verbatim", async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Eldril Sidewinder',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: {
          move: '8',
          strength: '3',
          agility: '2+',
          passing: '5+',
          armour: '8+',
        },
      },
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('BBL');
    expect(html).toContain('2+');
    expect(html).toContain('5+');
    expect(html).toContain('8+');
  });

  it('renders a dash for BBL passing when the page has no passing value', async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Eldril Sidewinder',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: {
          move: '8',
          strength: '3',
          agility: '2+',
          passing: undefined,
          armour: '8+',
        },
      },
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('BBL');
    expect(html).toContain('8');
    expect(html).toContain('3');
    expect(html).toContain('2+');
    expect(html).toContain('8+');
    expect(html).toContain('—');
  });

  it('highlights a BBL page with unreadable characteristics', async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Eldril Sidewinder',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: undefined,
      },
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('unreadable');
    expect(html).toContain('class="mismatch"');
  });

  it("renders TP's two rules-set rows with their own rules-set labels", async () => {
    const d = deps();
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [
        {
          name: 'Eldril Sidewinder',
          entries: [
            {
              rulesSet: 'BB2020',
              cost: 230000,
              specialRuleName: undefined,
              characteristics: {
                move: 8,
                strength: 3,
                agility: 2,
                passing: 5,
                armour: 8,
              },
              eligibleTeamRaces: [],
              skills: [],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
            },
            {
              rulesSet: 'BB2025',
              cost: 220000,
              specialRuleName: undefined,
              characteristics: {
                move: 8,
                strength: 3,
                agility: 3,
                passing: 0,
                armour: 8,
              },
              eligibleTeamRaces: [],
              skills: [],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
            },
          ],
        },
      ],
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('<h5>Characteristics — TP</h5>');

    expect(html).toContain('BB2020');
    expect(html).toContain('BB2025');
  });

  it('renders a TP entry with unreadable characteristics as dashes', async () => {
    const d = deps();
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [
        {
          name: 'Eldril Sidewinder',
          entries: [
            {
              rulesSet: 'BB2020',
              cost: undefined,
              specialRuleName: undefined,
              characteristics: undefined,
              eligibleTeamRaces: [],
              skills: [],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
            },
          ],
        },
      ],
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('BB2020');
    expect(html).toContain('—');
  });

  it('renders the curated entry matching by Name external id', async () => {
    const d = deps();
    d.externalIds.allForPosition.mockResolvedValue([
      { systemName: 'Name', externalId: 'Eldril Sidewinder' },
    ]);
    d.manual.characteristics.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Eldril Sidewinder' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 8,
        strength: 3,
        agility: 2,
        passing: 5,
        armour: 8,
      },
      {
        position: { system: 'Name', id: 'Someone Else' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 8,
        strength: 3,
        agility: 2,
        passing: 5,
        armour: 8,
      },
    ]);
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('<h5>Characteristics — Manual curation</h5>');
    expect(html).toContain('BB2020');
    expect(html).not.toContain('Someone Else');
  });

  it('falls back to a normalized Name match when the star owns no external ids', async () => {
    const d = deps();
    d.externalIds.allForPosition.mockResolvedValue([]);
    d.manual.characteristics.mockResolvedValue([
      {
        // Case-only difference from STAR.positionName — refMatches cannot
        // succeed (no owned external ids), so this can only be found through
        // StarPlayerNameMatcherService.normalize()'s case-folding.
        position: { system: 'Name', id: 'eldril sidewinder' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 8,
        strength: 3,
        agility: 2,
        passing: 5,
        armour: 8,
      },
    ]);
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('Manual curation');
    expect(html).toContain('BB2020');
  });

  it('renders a curated entry omitting passing as a dash', async () => {
    const d = deps();
    d.externalIds.allForPosition.mockResolvedValue([
      { systemName: 'Name', externalId: 'Eldril Sidewinder' },
    ]);
    d.manual.characteristics.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Eldril Sidewinder' },
        rulesSet: { system: 'Name', id: 'CRP' },
        move: 8,
        strength: 3,
        agility: 3,
        passing: undefined,
        armour: 8,
      },
    ]);
    const service = await makeService(d);

    expect(await service.render(STAR)).toContain('—');
  });

  it('renders the BBL, TP and manual sections in full, joined by newlines, omitting an empty manual section', async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Eldril Sidewinder',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: {
          move: '8',
          strength: '3',
          agility: '2+',
          passing: undefined,
          armour: '8+',
        },
      },
      notFoundNote: '',
    });
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [
        {
          name: 'Eldril Sidewinder',
          entries: [
            {
              rulesSet: 'BB2020',
              cost: undefined,
              specialRuleName: undefined,
              characteristics: {
                move: 8,
                strength: 3,
                agility: 2,
                passing: 0,
                armour: 8,
              },
              eligibleTeamRaces: [],
              skills: [],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
            },
            {
              rulesSet: 'CRP',
              cost: undefined,
              specialRuleName: undefined,
              characteristics: undefined,
              eligibleTeamRaces: [],
              skills: [],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
            },
          ],
        },
      ],
      notFoundNote: '',
    });
    d.manual.characteristics.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Someone Else' },
        ...MANUAL_STATS,
      },
    ]);
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toBe(
      [
        '<h5>Characteristics — BBL (current page values)</h5>' +
          table(PLAYER_CHARACTERISTICS, tr('8', '3', '2+', '—', '8+')),
        '<h5>Characteristics — TP</h5>' +
          table(
            RULES_SET_HEADERS,
            tr('BB2020', '8', '3', '2', '0', '8'),
            tr('CRP', '—', '—', '—', '—', '—'),
          ),
      ].join('\n'),
    );
  });

  it('renders the not-found and unreadable rows in full', async () => {
    const d = deps();
    const unreadable = deps();
    unreadable.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Eldril Sidewinder',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: undefined,
      },
      notFoundNote: '',
    });
    const service = await makeService(d);
    const unreadableService = await makeService(unreadable);

    expect(await service.render(STAR)).toBe(
      [
        '<h5>Characteristics — BBL (current page values)</h5>' +
          table(
            PLAYER_CHARACTERISTICS,
            mismatchTr(
              'no BBL page found for &quot;Eldril Sidewinder&quot; (no BBL typID recorded)',
              '—',
              '—',
              '—',
              '—',
            ),
          ),
        '<h5>Characteristics — TP</h5>' +
          table(
            RULES_SET_HEADERS,
            mismatchTr(
              'no TP entry found for spelling(s) Eldril Sidewinder',
              '—',
              '—',
              '—',
              '—',
              '—',
            ),
          ),
      ].join('\n'),
    );
    expect(await unreadableService.render(STAR)).toContain(
      table(
        PLAYER_CHARACTERISTICS,
        mismatchTr(
          'unreadable — no characteristics table on the page',
          '—',
          '—',
          '—',
          '—',
        ),
      ),
    );
  });

  it('keeps only the curated entries matching the star by external id or by Name, with dashes for missing values', async () => {
    const d = deps();
    d.externalIds.allForPosition.mockResolvedValue([
      { systemName: 'TP', externalId: '77' },
    ]);
    d.manual.characteristics.mockResolvedValue([
      {
        ...MANUAL_STATS,
        position: { system: 'TP', id: '77' },
        rulesSet: { system: 'Name', id: 'BY-REF' },
      },
      {
        ...MANUAL_STATS,
        position: { system: 'Name', id: 'eldril sidewinder' },
        rulesSet: { system: 'Name', id: 'BY-NAME' },
        passing: 4,
      },
      {
        ...MANUAL_STATS,
        position: { system: 'Name', id: 'Someone Else' },
        rulesSet: { system: 'Name', id: 'OTHER-NAME' },
      },
      {
        ...MANUAL_STATS,
        position: { system: 'TP', id: 'Eldril Sidewinder' },
        rulesSet: { system: 'Name', id: 'OTHER-SYSTEM' },
      },
    ]);
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain(
      '<h5>Characteristics — Manual curation</h5>' +
        table(
          RULES_SET_HEADERS,
          tr('BY-REF', '6', '3', '3', '—', '9'),
          tr('BY-NAME', '6', '3', '3', '4', '9'),
        ),
    );
  });
});
