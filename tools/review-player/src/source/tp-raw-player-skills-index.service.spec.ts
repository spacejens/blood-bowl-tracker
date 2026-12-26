import {
  TpFileNameService,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ReviewPlayerConfigService } from '../config/review-player-config.service';
import { TpAttributeModifiersReaderService } from './tp-attribute-modifiers-reader.service';
import type {
  TpEraFixture,
  TpTeamsFixture,
} from './tp-files-fixtures.test-helpers';
import { stubTpFiles } from './tp-files-fixtures.test-helpers';
import { TpRawPlayerSkillsIndexService } from './tp-raw-player-skills-index.service';
import { TpSkillMasterNamesService } from './tp-skill-master-names.service';

function defaultMasters(): MockProxy<TpSkillMasterNamesService> {
  const masters = mock<TpSkillMasterNamesService>();
  masters.masterFor.mockResolvedValue(undefined);
  return masters;
}

async function makeServiceFrom(
  fixtures: { eras?: TpEraFixture[]; teams?: TpTeamsFixture[] },
  masters: MockProxy<TpSkillMasterNamesService> = defaultMasters(),
): Promise<TpRawPlayerSkillsIndexService> {
  const tpFiles = mock<TpFilesReaderService>();
  stubTpFiles(tpFiles, fixtures);
  const config: MockProxy<ReviewPlayerConfigService> =
    mock<ReviewPlayerConfigService>();
  config.getDataDir.mockReturnValue('/data/tp');
  const moduleRef = await Test.createTestingModule({
    providers: [
      TpRawPlayerSkillsIndexService,
      // Pure and dependency-free, so passed real rather than mocked.
      LenientPropertyService,
      TpAttributeModifiersReaderService,
      TpFileNameService,
      { provide: TpFilesReaderService, useValue: tpFiles },
      { provide: ReviewPlayerConfigService, useValue: config },
      { provide: TpSkillMasterNamesService, useValue: masters },
    ],
  }).compile();
  return moduleRef.get(TpRawPlayerSkillsIndexService);
}

/** Files in one competition, listed in the order given. */
function makeService(
  files: Record<string, unknown>,
  masters: MockProxy<TpSkillMasterNamesService> = defaultMasters(),
  teams: TpTeamsFixture[] = [],
): Promise<TpRawPlayerSkillsIndexService> {
  return makeServiceFrom(
    {
      eras: Object.entries(files).map(([name, body]) => ({
        era: 'fourth-era',
        competition: 'a-cup',
        name,
        body,
      })),
      teams,
    },
    masters,
  );
}

describe('TpRawPlayerSkillsIndexService', () => {
  it("splits template skills from the player's own gained skills", async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 2412443,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            lineUpMaster: {
              ma: 6,
              st: 3,
              ag: 3,
              pa: 4,
              av: 9,
              skills: [
                { skillMasterId: 275, skillMaster: { id: 275, name: 'Decay' } },
              ],
            },
            skills: [
              {
                skillMasterId: 261,
                // A real, non-elite skillMaster embedding: local isElite is
                // absent, as it is for the vast majority of real TP data.
                skillMaster: { id: 261, name: 'Guard' },
                isRandom: false,
              },
            ],
          },
        ],
      },
    });

    const advancements = await service.advancementsFor('2412443');

    expect(advancements?.startingSkills).toEqual([
      {
        skillMasterId: 275,
        name: 'Decay',
        attributeValue: undefined,
        isElite: false,
      },
    ]);
    expect(advancements?.gainedSkills).toEqual([
      {
        skillMasterId: 261,
        name: 'Guard',
        attributeValue: undefined,
        isElite: false,
        isRandom: false,
      },
    ]);
  });

  it('resolves isElite via the scanned master index when the local skillMaster embedding omits it', async () => {
    // This is why the master index exists: TP writes a partial skillMaster
    // record at this embedding path that essentially never carries isElite:
    // true, even for skills that genuinely are elite. The real flag only shows
    // up on other embeddings of the same id elsewhere in the roster files,
    // which TpSkillMasterNamesService scans and OR-accumulates — mocked here
    // to isolate this service's own logic.
    const masters: MockProxy<TpSkillMasterNamesService> =
      mock<TpSkillMasterNamesService>();
    masters.masterFor.mockResolvedValue({ name: 'Guard', isElite: true });
    const service = await makeService(
      {
        'rosters_1.json': {
          lineUps: [
            {
              id: 2412443,
              ma: 6,
              st: 3,
              ag: 3,
              pa: 4,
              av: 9,
              lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
              skills: [
                {
                  skillMasterId: 261,
                  skillMaster: { id: 261, name: 'Guard' },
                  isRandom: false,
                },
              ],
            },
          ],
        },
      },
      masters,
    );

    const advancements = await service.advancementsFor('2412443');

    expect(advancements?.gainedSkills).toEqual([
      {
        skillMasterId: 261,
        name: 'Guard',
        attributeValue: undefined,
        isElite: true,
        isRandom: false,
      },
    ]);
  });

  it('prefers the roster snapshot with the higher totalStarPlayerPoints, regardless of directory order', async () => {
    // Two roster files can share the exact same filename number across two
    // unrelated competitions (TP appears to number these per team, not per
    // upload), so the file number itself carries no chronological meaning.
    // Here "a-cup" alphabetically precedes "b-cup", so a filename-based or
    // directory-order-based tie-break would keep the stale a-cup snapshot even
    // though b-cup is the later, more complete one.
    const lineUp = (
      totalStarPlayerPoints: number,
      skills: unknown[],
    ): unknown => ({
      lineUps: [
        {
          id: 2463394,
          ma: 6,
          st: 3,
          ag: 3,
          pa: 4,
          av: 9,
          totalStarPlayerPoints,
          lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
          skills,
        },
      ],
    });
    const service = await makeServiceFrom({
      eras: [
        {
          era: 'fourth-era',
          competition: 'a-cup',
          name: 'rosters_164848.json',
          body: lineUp(3, []),
        },
        {
          era: 'fourth-era',
          competition: 'b-cup',
          name: 'rosters_164848.json',
          body: lineUp(26, [
            {
              skillMasterId: 263,
              skillMaster: { id: 263, name: 'Mighty Blow' },
              isRandom: false,
            },
          ]),
        },
      ],
    });

    const advancements = await service.advancementsFor('2463394');

    expect(advancements?.gainedSkills).toEqual([
      {
        skillMasterId: 263,
        name: 'Mighty Blow',
        attributeValue: undefined,
        isElite: false,
        isRandom: false,
      },
    ]);
  });

  it("ignores the entry's own per-pick isElite field", async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 88,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
            skills: [
              {
                skillMasterId: 30,
                // The per-pick isElite disagrees with skillMaster.isElite,
                // as it does across nearly all real TP data. The local
                // skillMaster's own value must win over the per-pick field.
                skillMaster: { id: 30, name: 'Frenzy', isElite: false },
                isRandom: false,
                isElite: true,
              },
            ],
          },
        ],
      },
    });

    const advancements = await service.advancementsFor('88');

    expect(advancements?.gainedSkills).toEqual([
      {
        skillMasterId: 30,
        name: 'Frenzy',
        attributeValue: undefined,
        isElite: false,
        isRandom: false,
      },
    ]);
  });

  it('reads a skill attribute value off the embedded attribute master', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 500,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
            skills: [
              {
                skillMasterId: 15,
                skillMaster: { id: 15, name: 'Mighty Blow' },
                skillAttributeMaster: { value: '4+', type: 0 },
                isRandom: true,
                isElite: false,
              },
            ],
          },
        ],
      },
    });

    const advancements = await service.advancementsFor('500');

    expect(advancements?.gainedSkills).toEqual([
      {
        skillMasterId: 15,
        name: 'Mighty Blow',
        attributeValue: '4+',
        isElite: false,
        isRandom: true,
      },
    ]);
  });

  it('derives per-characteristic improvements against the position template', async () => {
    // MA/ST/AV improve upwards; AG/PA are roll targets, so they improve
    // downwards. A worse-than-template value counts as no improvement.
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 7,
            ma: 7,
            st: 4,
            ag: 2,
            pa: 4,
            av: 8,
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
            skills: [],
          },
        ],
      },
    });

    expect((await service.advancementsFor('7'))?.characteristicDiffs).toEqual({
      move: 1,
      strength: 1,
      agility: 1,
      passing: 0,
      armour: 0,
    });
  });

  it('reports no improvement for a characteristic missing from the entry, rather than treating it as zero', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 8,
            ma: 7,
            st: 4,
            ag: 2,
            // `pa` and `av` are absent on the entry itself.
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
            skills: [],
          },
        ],
      },
    });

    expect((await service.advancementsFor('8'))?.characteristicDiffs).toEqual({
      move: 1,
      strength: 1,
      agility: 1,
      passing: 0,
      armour: 0,
    });
  });

  it('reports no improvement for a characteristic missing from the template, rather than treating it as zero', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 9,
            ma: 7,
            st: 4,
            ag: 2,
            pa: 4,
            av: 10,
            lineUpMaster: {
              ma: 6,
              st: 3,
              ag: 3,
              // `pa` and `av` are absent on the template itself. Without the
              // absence check, a missing template av (falling back to 0) would
              // make a current av of 10 look like a 10-point increase.
              skills: [],
            },
            skills: [],
          },
        ],
      },
    });

    expect((await service.advancementsFor('9'))?.characteristicDiffs).toEqual({
      move: 1,
      strength: 1,
      agility: 1,
      passing: 0,
      armour: 0,
    });
  });

  it('reports no template when the roster entry carries none', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 42,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            skills: [
              {
                skillMasterId: 10,
                skillMaster: { id: 10, name: 'Block' },
                isRandom: false,
                isElite: false,
              },
            ],
          },
        ],
      },
    });

    const advancements = await service.advancementsFor('42');

    expect(advancements?.hasTemplate).toBe(false);
    expect(advancements?.startingSkills).toEqual([]);
    expect(advancements?.characteristicDiffs).toEqual({
      move: 0,
      strength: 0,
      agility: 0,
      passing: 0,
      armour: 0,
    });
  });

  it('reports a missing isRandom as undefined rather than guessing', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 99,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
            skills: [
              {
                skillMasterId: 20,
                skillMaster: { id: 20, name: 'Dodge' },
                isElite: false,
              },
            ],
          },
        ],
      },
    });

    const advancements = await service.advancementsFor('99');

    expect(advancements?.gainedSkills).toEqual([
      {
        skillMasterId: 20,
        name: 'Dodge',
        attributeValue: undefined,
        isElite: false,
        isRandom: undefined,
      },
    ]);
  });

  it('returns undefined for a line-up id no roster file carries', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 1,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
            skills: [],
          },
        ],
      },
    });

    expect(await service.advancementsFor('999999')).toBeUndefined();
  });

  it('returns undefined for a non-numeric external id', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 1,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] },
            skills: [],
          },
        ],
      },
    });

    expect(await service.advancementsFor('not-a-number')).toBeUndefined();
  });

  it("reports the roster entry's SPP fields verbatim", async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 77,
            totalStarPlayerPoints: 16,
            starPlayerPoints: 4,
            pendingImprovements: 0,
          },
        ],
      },
    });

    expect(await service.sppFiguresFor('77')).toEqual({
      totalStarPlayerPoints: 16,
      starPlayerPoints: 4,
      pendingImprovements: 0,
    });
  });

  it('reports a missing SPP field as undefined, never as zero', async () => {
    const service = await makeService({
      'rosters_1.json': { lineUps: [{ id: 77, starPlayerPoints: 'x' }] },
    });

    expect(await service.sppFiguresFor('77')).toEqual({
      totalStarPlayerPoints: undefined,
      starPlayerPoints: undefined,
      pendingImprovements: undefined,
    });
  });

  it('takes the SPP fields from the same snapshot as the skills', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [{ id: 77, totalStarPlayerPoints: 30, starPlayerPoints: 2 }],
      },
      'rosters_2.json': {
        lineUps: [{ id: 77, totalStarPlayerPoints: 10, starPlayerPoints: 10 }],
      },
    });

    expect(await service.sppFiguresFor('77')).toEqual({
      totalStarPlayerPoints: 30,
      starPlayerPoints: 2,
      pendingImprovements: undefined,
    });
  });

  it('lets a later file with a higher totalStarPlayerPoints override an earlier one', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [{ id: 77, totalStarPlayerPoints: 10, starPlayerPoints: 10 }],
      },
      'rosters_2.json': {
        lineUps: [
          {
            id: 77,
            totalStarPlayerPoints: 30,
            starPlayerPoints: 2,
            skills: [
              { skillMasterId: 20, skillMaster: { id: 20, name: 'Dodge' } },
            ],
          },
        ],
      },
    });

    expect(await service.sppFiguresFor('77')).toEqual({
      totalStarPlayerPoints: 30,
      starPlayerPoints: 2,
      pendingImprovements: undefined,
    });
    expect(
      (await service.advancementsFor('77'))?.gainedSkills.map((s) => s.name),
    ).toEqual(['Dodge']);
  });

  it("keeps a gained skill's boolean isExtra flag and omits a missing one", async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 77,
            skills: [
              {
                skillMasterId: 30,
                skillMaster: { id: 30, name: 'Hatred' },
                isExtra: true,
              },
              {
                skillMasterId: 31,
                skillMaster: { id: 31, name: 'Block' },
                isExtra: false,
              },
              {
                skillMasterId: 32,
                skillMaster: { id: 32, name: 'Dodge' },
                isExtra: 'yes',
              },
            ],
          },
        ],
      },
    });

    const gained = (await service.advancementsFor('77'))?.gainedSkills;

    expect(gained?.map((s) => s.isExtra)).toEqual([true, false, undefined]);
    expect(gained?.[2]).not.toHaveProperty('isExtra');
  });

  it('returns undefined for a line-up id no roster file carries', async () => {
    const service = await makeService({ 'rosters_1.json': { lineUps: [] } });

    expect(await service.sppFiguresFor('77')).toBeUndefined();
  });

  it('returns undefined for an external id that is not a line-up id', async () => {
    const service = await makeService({});

    expect(await service.sppFiguresFor('abc')).toBeUndefined();
  });

  it('reads the local skillMaster isElite flag when the master index says non-elite', async () => {
    const masters = mock<TpSkillMasterNamesService>();
    masters.masterFor.mockResolvedValue({ name: 'Guard', isElite: false });
    const service = await makeService(
      {
        'rosters_1.json': {
          lineUps: [
            {
              id: 5,
              skills: [
                {
                  skillMasterId: 261,
                  skillMaster: { id: 261, name: 'Guard', isElite: true },
                },
              ],
            },
          ],
        },
      },
      masters,
    );

    expect((await service.advancementsFor('5'))?.gainedSkills[0]?.isElite).toBe(
      true,
    );
  });

  it('reports an empty skill name as undefined', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 5,
            skills: [
              { skillMasterId: 261, skillMaster: { id: 261, name: '' } },
            ],
          },
        ],
      },
    });

    const gained = defined(
      (await service.advancementsFor('5'))?.gainedSkills[0],
    );
    expect(gained.name).toBeUndefined();
  });

  it('drops a gained skill that has no skillMasterId and tolerates a null skill', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 5,
            skills: [
              null,
              { skillMaster: { id: 1, name: 'Nameless' } },
              { skillMasterId: 261, skillMaster: { id: 261, name: 'Guard' } },
            ],
          },
        ],
      },
    });

    expect(
      (await service.advancementsFor('5'))?.gainedSkills.map((s) => s.name),
    ).toEqual(['Guard']);
  });

  it('derives passing and armour improvements in their own directions', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 5,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 3,
            av: 10,
            lineUpMaster: { ma: 6, st: 3, ag: 3, pa: 5, av: 9, skills: [] },
            skills: [],
          },
        ],
      },
    });

    expect((await service.advancementsFor('5'))?.characteristicDiffs).toEqual({
      move: 0,
      strength: 0,
      agility: 0,
      passing: 2,
      armour: 1,
    });
  });

  it('reports no template when lineUpMaster is null', async () => {
    const service = await makeService({
      'rosters_1.json': { lineUps: [{ id: 5, lineUpMaster: null }] },
    });

    expect((await service.advancementsFor('5'))?.hasTemplate).toBe(false);
  });

  it('keeps the first roster entry when a later one has the same totalStarPlayerPoints', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [{ id: 77, totalStarPlayerPoints: 10, starPlayerPoints: 1 }],
      },
      'rosters_2.json': {
        lineUps: [{ id: 77, totalStarPlayerPoints: 10, starPlayerPoints: 2 }],
      },
    });

    expect((await service.sppFiguresFor('77'))?.starPlayerPoints).toBe(1);
  });

  it('ignores line-ups carried by a file that is not a roster file', async () => {
    const service = await makeService({
      'match_1.json': { lineUps: [{ id: 77, starPlayerPoints: 4 }] },
    });

    expect(await service.sppFiguresFor('77')).toBeUndefined();
  });

  it('skips a roster file that fails to read', async () => {
    const service = await makeService({
      'rosters_1.json': new Error('EIO'),
      'rosters_2.json': { lineUps: [{ id: 77, starPlayerPoints: 4 }] },
    });

    expect((await service.sppFiguresFor('77'))?.starPlayerPoints).toBe(4);
  });

  it('does not index a roster file under teams/, which is not an era', async () => {
    const service = await makeService({}, defaultMasters(), [
      {
        rulesSet: 'BB2020',
        name: 'rosters_1.json',
        body: {
          lineUps: [
            {
              id: 77,
              ma: 6,
              st: 3,
              ag: 3,
              pa: 4,
              av: 9,
              skills: [
                { skillMasterId: 261, skillMaster: { id: 261, name: 'Guard' } },
              ],
            },
          ],
        },
      },
    ]);

    expect(await service.advancementsFor('77')).toBeUndefined();
  });

  it("reports TP's improvements for every player of a roster that states modifiers", async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            id: 1,
            attributeModifiers: [
              { attribute: 'AG', value: 1 },
              { attribute: 'AG', value: -1 },
            ],
          },
          { id: 2 },
        ],
      },
    });

    expect((await service.advancementsFor('1'))?.reportedImprovements).toEqual({
      MA: 0,
      ST: 0,
      AG: 1,
      PA: 0,
      AV: 0,
    });
    expect((await service.advancementsFor('2'))?.reportedImprovements).toEqual({
      MA: 0,
      ST: 0,
      AG: 0,
      PA: 0,
      AV: 0,
    });
  });

  it('decides per roster file, following the snapshot it selects', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          { id: 1, totalStarPlayerPoints: 20 },
          { id: 2, totalStarPlayerPoints: 5 },
        ],
      },
      'rosters_2.json': {
        lineUps: [
          {
            id: 1,
            totalStarPlayerPoints: 10,
            attributeModifiers: [{ attribute: 'MA', value: 1 }],
          },
          { id: 2, totalStarPlayerPoints: 10 },
        ],
      },
    });

    expect(await service.advancementsFor('1')).toBeDefined();
    expect(
      (await service.advancementsFor('1'))?.reportedImprovements,
    ).toBeUndefined();
    expect(
      (await service.advancementsFor('2'))?.reportedImprovements,
    ).not.toBeUndefined();
  });

  it('prefers the snapshot from a file stating modifiers at equal totals', async () => {
    const entry = { id: 1, totalStarPlayerPoints: 7 };
    const listing = (value: number) => ({
      lineUps: [
        {
          ...entry,
          attributeModifiers: [{ attribute: 'MA', value }],
        },
      ],
    });
    const service = await makeService({
      'rosters_1.json': { lineUps: [entry] },
      'rosters_2.json': listing(1),
      'rosters_3.json': { lineUps: [entry] },
      'rosters_4.json': listing(-1),
    });

    expect(
      (await service.advancementsFor('1'))?.reportedImprovements,
    ).toMatchObject({ MA: 1 });
  });
});
