import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { StarPlayerExternalIdsService } from '../shared/star-player-external-ids.service';
import { StarPlayerNameMatcherService } from '../shared/star-player-name-matcher.service';
import { StarSourceLookupService } from '../shared/star-source-lookup.service';
import { ManualRawDataService } from '../source/manual-raw-data.service';
import { StarPlayerIdentityRawRendererService } from './identity-raw-renderer.service';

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
  manual.starPlayers.mockResolvedValue([]);
  return { externalIds, lookup, manual };
}

async function makeService(
  overrides: Deps,
): Promise<StarPlayerIdentityRawRendererService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      StarPlayerIdentityRawRendererService,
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
  return moduleRef.get(StarPlayerIdentityRawRendererService);
}

const tr = (...cells: string[]): string =>
  `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;

const mismatchTr = (cells: string[], differing: number[] = []): string =>
  `<tr class="mismatch">${cells
    .map((cell, index) =>
      differing.includes(index)
        ? `<td class="mismatch-cell">${cell}</td>`
        : `<td>${cell}</td>`,
    )
    .join('')}</tr>`;

const table = (headers: readonly string[], ...rows: string[]): string =>
  `<table><thead><tr>${headers.map((header) => `<th>${header}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;

const FIELD_VALUE = ['Field', 'Value'];
const TP_HEADERS = [
  'TP name',
  'Rules set',
  'Cost',
  'Special rule',
  'Eligible rosters',
];
const MANUAL_HEADERS = ['Curated name', 'Registered external ids'];

const NOT_FOUND_BBL =
  'no BBL page found for &quot;Eldril Sidewinder&quot; (no BBL typID recorded)';
const NOT_FOUND_TP = 'no TP entry found for spelling(s) Eldril Sidewinder';
const NO_MANUAL = 'no curated entry found for &quot;Eldril Sidewinder&quot;';

describe('StarPlayerIdentityRawRendererService', () => {
  it('highlights BBL and TP as not found when neither source has the star', async () => {
    const service = await makeService(deps());

    const html = await service.render(STAR);

    expect(html).toContain('no BBL page found for');
    expect(html).toContain('no TP entry found for spelling(s)');
    expect(html).toContain('class="mismatch"');
  });

  it('labels every source sub-section with the identity aspect', async () => {
    const service = await makeService(deps());

    const html = await service.render(STAR);

    expect(html).toContain('<h5>Identity — BBL</h5>');
    expect(html).toContain('<h5>Identity — TP</h5>');
    expect(html).toContain('<h5>Identity — Manual curation</h5>');
  });

  it("renders BBL's page found by typID", async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Eldril Sidewinder',
        cost: '230 000 gp',
        canPlayFor: 'Any team with Elven Kingdoms League',
        skills: 'Catch, Dodge',
        skillRefs: [],
        characteristics: undefined,
      },
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('BBL');
    expect(html).toContain('230 000 gp');
    expect(html).toContain('126');
  });

  it("renders TP's per-rules-set costs", async () => {
    const d = deps();
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [
        {
          name: 'Eldril Sidewinder',
          entries: [
            {
              rulesSet: 'BB2025',
              cost: 220000,
              specialRuleName: 'Elven Kingdoms League',
              characteristics: undefined,
              eligibleTeamRaces: ['WoodElf_BB2025'],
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

    expect(html).toContain('<h5>Identity — TP</h5>');

    expect(html).toContain('BB2025');
    expect(html).toContain('220000');
  });

  it('renders the curated entry matched by external id, independent of name matching', async () => {
    const d = deps();
    d.externalIds.allForPosition.mockResolvedValue([
      { systemName: 'Name', externalId: 'Eldril Sidewinder' },
    ]);
    d.manual.starPlayers.mockResolvedValue([
      {
        // Deliberately not STAR.positionName, so this entry can only match
        // through its external id — matchesName(...) must not short-circuit.
        name: 'Curated Alias For Eldril',
        externalIds: [{ system: 'Name', id: 'Eldril Sidewinder' }],
      },
      { name: 'Someone Else', externalIds: [] },
    ]);
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('Manual curation');
    expect(html).toContain('Curated Alias For Eldril');
    expect(html).not.toContain('Someone Else');
  });

  it('highlights a missing curated entry instead of omitting the manual section', async () => {
    const service = await makeService(deps());

    const html = await service.render(STAR);

    expect(html).toContain('Manual curation');
    expect(html).toContain(
      'no curated entry found for &quot;Eldril Sidewinder&quot;',
    );
    expect(html).toContain('class="mismatch"');
  });

  it('highlights a BBL/TP name disagreement beyond spelling conventions', async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Griff Oberwald',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: undefined,
      },
      notFoundNote: '',
    });
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [{ name: 'Eldril Sidewinder', entries: [] }],
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('<h5>BBL / TP name agreement</h5>');

    expect(html).toContain('<tr class="mismatch">');
    expect(html).toContain(
      '<td>Griff Oberwald</td><td>Eldril Sidewinder</td><td class="mismatch-cell">MISMATCH</td>',
    );
  });

  it('leaves the name columns unemphasised in a verdict mismatch row', async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Griff Oberwald',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: undefined,
      },
      notFoundNote: '',
    });
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [{ name: 'Eldril Sidewinder', entries: [] }],
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).not.toContain('<td class="mismatch-cell">Griff Oberwald</td>');
    expect(html).not.toContain(
      '<td class="mismatch-cell">Eldril Sidewinder</td>',
    );
  });

  it('flags a mismatch carried by a second TP spelling, not just the first', async () => {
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
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [
        { name: 'Eldril Sidewinder', entries: [] },
        { name: 'Something Entirely Different', entries: [] },
      ],
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('agree');
    expect(html).toContain('MISMATCH');
    expect(html).toContain('Something Entirely Different');
  });

  it('does not call a duo-star spelling difference a mismatch', async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Dolfar Longstride (& Grak)',
        cost: undefined,
        canPlayFor: undefined,
        skills: undefined,
        skillRefs: [],
        characteristics: undefined,
      },
      notFoundNote: '',
    });
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [{ name: 'Dolfar Longstride', entries: [] }],
      notFoundNote: '',
    });
    const service = await makeService(d);

    const html = await service.render(STAR);

    expect(html).toContain('agree');
    expect(html).not.toContain('MISMATCH');
  });

  it('renders the not-found rows of all three sections, with no agreement table', async () => {
    const service = await makeService(deps());

    expect(await service.render(STAR)).toBe(
      [
        '<h5>Identity — BBL</h5>' +
          table(FIELD_VALUE, mismatchTr(['BBL', NOT_FOUND_BBL])),
        '<h5>Identity — TP</h5>' +
          table(TP_HEADERS, mismatchTr([NOT_FOUND_TP, '—', '—', '—', '—'])),
        '<h5>Identity — Manual curation</h5>' +
          table(MANUAL_HEADERS, mismatchTr([NO_MANUAL, '—'])),
      ].join('\n'),
    );
  });

  it('renders every section in full, with dashes for absent optional values and the agreement table last', async () => {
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
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [
        {
          name: 'Eldril Sidewinder',
          entries: [
            {
              rulesSet: 'BB2025',
              cost: 220000,
              specialRuleName: 'Elven Kingdoms League',
              characteristics: undefined,
              eligibleTeamRaces: ['A', 'B'],
              skills: [],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
            },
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
    d.manual.starPlayers.mockResolvedValue([
      {
        name: 'Eldril Sidewinder',
        externalIds: [
          { system: 'Name', id: 'Eldril Sidewinder' },
          { system: 'TP', id: '99' },
        ],
      },
    ]);
    const service = await makeService(d);

    expect(await service.render(STAR)).toBe(
      [
        '<h5>Identity — BBL</h5>' +
          table(
            FIELD_VALUE,
            tr('BBL typID', '126'),
            tr('Page name', 'Eldril Sidewinder'),
            tr('Inducement price', '—'),
            tr('Can play for', '—'),
            tr('Skills', '—'),
          ),
        '<h5>Identity — TP</h5>' +
          table(
            TP_HEADERS,
            tr(
              'Eldril Sidewinder',
              'BB2025',
              '220000',
              'Elven Kingdoms League',
              '2',
            ),
            tr('Eldril Sidewinder', 'BB2020', '—', '—', '0'),
          ),
        '<h5>Identity — Manual curation</h5>' +
          table(
            MANUAL_HEADERS,
            '<tr><td>Eldril Sidewinder</td><td>Name: Eldril Sidewinder<br>TP: 99</td></tr>',
          ),
        '<h5>BBL / TP name agreement</h5>' +
          table(
            ['BBL name', 'TP name', 'Verdict'],
            tr('Eldril Sidewinder', 'Eldril Sidewinder', 'agree'),
          ),
      ].join('\n'),
    );
  });

  it('renders the BBL page fields verbatim when all are present', async () => {
    const d = deps();
    d.lookup.bblStarFor.mockResolvedValue({
      star: {
        typId: '126',
        name: 'Eldril Sidewinder',
        cost: '230 000 gp',
        canPlayFor: 'Any team',
        skills: 'Catch, Dodge',
        skillRefs: [],
        characteristics: undefined,
      },
      notFoundNote: '',
    });
    const service = await makeService(d);

    expect(await service.render(STAR)).toContain(
      table(
        FIELD_VALUE,
        tr('BBL typID', '126'),
        tr('Page name', 'Eldril Sidewinder'),
        tr('Inducement price', '230 000 gp'),
        tr('Can play for', 'Any team'),
        tr('Skills', 'Catch, Dodge'),
      ),
    );
  });

  it('renders the agreement table with a highlighted verdict cell when TP and BBL spell the name differently', async () => {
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
    d.lookup.tpStarsFor.mockResolvedValue({
      stars: [{ name: 'Someone Else', entries: [] }],
      notFoundNote: '',
    });
    const service = await makeService(d);

    expect(await service.render(STAR)).toContain(
      '<h5>BBL / TP name agreement</h5>' +
        table(
          ['BBL name', 'TP name', 'Verdict'],
          mismatchTr(['Eldril Sidewinder', 'Someone Else', 'MISMATCH'], [2]),
        ),
    );
  });

  it('omits the agreement table when BBL has the star but TP does not', async () => {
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

    expect(await service.render(STAR)).not.toContain('agreement');
  });
});
