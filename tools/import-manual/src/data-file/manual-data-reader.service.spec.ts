import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import type * as NodeFsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ManualBatchLayoutService } from '@blood-bowl-tracker/manual-batch';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';
import { ZodError } from 'zod';

import { ManualDataReader } from './manual-data-reader.service';

// readdir hands back names in descending order, so a reader that relied on the
// directory listing's own order instead of sorting would read files backwards.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFsPromises>();
  return {
    ...actual,
    readdir: async (path: string, options: { withFileTypes: true }) => {
      const entries = await actual.readdir(path, options);
      return [...entries].sort((a, b) => b.name.localeCompare(a.name));
    },
  };
});

const ref = (id: string) => ({ system: 'Name', id });
const ids = (id: string) => [ref(id)];

/**
 * A data file with exactly one valid entry in every section, each marked by
 * `tag` so a pooled result shows which file an entry came from.
 */
function fileWithEverySection(tag: string): Record<string, unknown[]> {
  return {
    externalSystems: [{ name: `sys-${tag}`, category: 'bookkeeping' }],
    rulesSets: [{ name: `rs-${tag}`, externalIds: ids(tag) }],
    skills: [{ name: `skill-${tag}`, externalIds: ids(tag) }],
    skillRulesSets: [
      { skill: ref(tag), rulesSet: ref('CRP'), category: 'general' },
    ],
    keywords: [{ name: `kw-${tag}`, kind: 'species', externalIds: ids(tag) }],
    leagues: [{ name: `league-${tag}`, externalIds: ids(tag) }],
    eras: [{ name: `era-${tag}`, externalIds: ids(tag) }],
    races: [{ name: `race-${tag}`, externalIds: ids(tag) }],
    positions: [{ name: `pos-${tag}`, externalIds: ids(tag) }],
    positionRulesSets: [
      {
        position: ref(tag),
        rulesSet: ref('CRP'),
        move: 6,
        strength: 3,
        agility: 3,
        armour: 8,
      },
    ],
    positionRulesSetSkills: [
      { position: ref(tag), rulesSet: ref('CRP'), skills: [ref('Block')] },
    ],
    positionRulesSetSkillCategories: [
      {
        position: ref(tag),
        rulesSet: ref('CRP'),
        primary: ['general'],
        secondary: [],
      },
    ],
    coaches: [{ name: `coach-${tag}`, externalIds: ids(tag) }],
    teams: [{ name: `team-${tag}`, externalIds: ids(tag) }],
    competitions: [{ name: `comp-${tag}`, externalIds: ids(tag) }],
    sppAwardValues: [
      { rulesSet: ref('CRP'), actionType: 'touchdown', sppValue: 3 },
    ],
    advancementCosts: [
      {
        rulesSet: ref('CRP'),
        advancementNumber: 1,
        advancementKind: 'table_roll',
        sppCost: 6,
      },
    ],
    trophies: [
      {
        name: `trophy-${tag}`,
        recipientKind: 'team',
        awardRuleKind: 'direct_source',
        externalIds: ids(tag),
      },
    ],
    competitionGroups: [
      { name: `group-${tag}`, league: ref('L'), namePattern: '^x$' },
    ],
    trophyAwards: [
      { trophy: `trophy-${tag}`, competition: ref(tag), player: ref(tag) },
    ],
    playerAdvancementOrders: [
      { player: ref(tag), advancements: [{ characteristic: 'AG' }] },
    ],
    incompletePlayerFills: [
      {
        player: { system: 'tourplay.net', id: tag },
        status: 'active',
        characteristics: { ma: 6, st: 3, ag: 3, pa: 4, av: 9 },
        sppTotal: 0,
        unspentSpp: 0,
        startingSkills: [ref('Block')],
        advancements: [],
      },
    ],
    lastingInjuryRepairs: [{ player: { system: 'tourplay.net', id: tag } }],
  };
}

describe('ManualDataReader', () => {
  let dir: string;
  let layout: MockProxy<ManualBatchLayoutService>;
  let reader: ManualDataReader;

  beforeEach(async () => {
    layout = mock<ManualBatchLayoutService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ManualDataReader,
        { provide: ManualBatchLayoutService, useValue: layout },
      ],
    }).compile();
    reader = moduleRef.get(ManualDataReader);
    dir = mkdtempSync(join(tmpdir(), 'import-manual-data-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** Makes the layout service answer `parsed` for the file `name`. */
  function stubParsed(name: string, parsed: unknown): void {
    layout.readJson5.calledWith(join(dir, name)).mockResolvedValue(parsed);
  }

  /** Creates the file, so the listing finds it, and stubs what it parses to. */
  function write(name: string, parsed: unknown): void {
    writeFileSync(join(dir, name), '', 'utf8');
    stubParsed(name, parsed);
  }

  it('pools every section across files, in filename order', async () => {
    write('a.json5', fileWithEverySection('a'));
    write('b.json5', fileWithEverySection('b'));

    const data = await reader.read(dir);

    expect(Object.keys(data)).toHaveLength(23);
    for (const [section, entries] of Object.entries(data)) {
      expect(entries, section).toHaveLength(2);
    }
    expect(data.externalSystems.map((e) => e.name)).toEqual(['sys-a', 'sys-b']);
    expect(data.rulesSets.map((e) => e.name)).toEqual(['rs-a', 'rs-b']);
    expect(data.skills.map((e) => e.name)).toEqual(['skill-a', 'skill-b']);
    expect(data.skillRulesSets.map((e) => e.skill.id)).toEqual(['a', 'b']);
    expect(data.eras.map((e) => e.name)).toEqual(['era-a', 'era-b']);
    expect(data.races.map((e) => e.name)).toEqual(['race-a', 'race-b']);
    expect(data.positions.map((e) => e.name)).toEqual(['pos-a', 'pos-b']);
    expect(data.positionRulesSets.map((e) => e.position.id)).toEqual([
      'a',
      'b',
    ]);
    expect(data.positionRulesSetSkills.map((e) => e.position.id)).toEqual([
      'a',
      'b',
    ]);
    expect(data.teams.map((e) => e.name)).toEqual(['team-a', 'team-b']);
    expect(data.sppAwardValues).toHaveLength(2);
    expect(data.trophyAwards.map((e) => e.player.id)).toEqual(['a', 'b']);
    expect(data.playerAdvancementOrders.map((e) => e.player.id)).toEqual([
      'a',
      'b',
    ]);
    expect(data.incompletePlayerFills.map((e) => e.player.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('pools sections across multiple files', async () => {
    write('a.json5', {
      coaches: [
        { name: 'Bob', externalIds: [{ system: 'Name', id: 'name:bob' }] },
      ],
    });
    write('b.json5', {
      coaches: [
        { name: 'Sue', externalIds: [{ system: 'Name', id: 'name:sue' }] },
      ],
      leagues: [{ name: 'L', externalIds: [{ system: 'Name', id: 'name:l' }] }],
    });

    const data = await reader.read(dir);

    expect(data.coaches.map((c) => c.name)).toEqual(['Bob', 'Sue']);
    expect(data.leagues).toHaveLength(1);
  });

  it('reads files in alphabetical order', async () => {
    write('2.json5', {
      coaches: [
        { name: 'Second', externalIds: [{ system: 'Name', id: 'name:2' }] },
      ],
    });
    write('1.json5', {
      coaches: [
        { name: 'First', externalIds: [{ system: 'Name', id: 'name:1' }] },
      ],
    });

    const data = await reader.read(dir);

    expect(data.coaches.map((c) => c.name)).toEqual(['First', 'Second']);
  });

  it('follows a symlinked .json5 file', async () => {
    // readdir never follows symlinks, so a curated file that is a symlink to
    // another batch's copy would be silently skipped. No curated data uses
    // one today, but the reader still supports it.
    const linked = {
      coaches: [
        {
          name: 'Linked',
          externalIds: [{ system: 'Name', id: 'name:linked' }],
        },
      ],
    };
    write('real.json5', linked);
    symlinkSync(join(dir, 'real.json5'), join(dir, 'zz-link.json5'));
    stubParsed('zz-link.json5', linked);

    const data = await reader.read(dir);

    expect(data.coaches.map((c) => c.name)).toEqual(['Linked', 'Linked']);
  });

  it('ignores non-.json5 files and subdirectories (non-recursive)', async () => {
    write('keep.json5', {
      coaches: [
        { name: 'Keep', externalIds: [{ system: 'Name', id: 'name:k' }] },
      ],
    });
    write('ignore.txt', 'not json5');
    write('ignore.json', { coaches: [] });

    const data = await reader.read(dir);

    expect(data.coaches.map((c) => c.name)).toEqual(['Keep']);
  });

  it('ignores a .json5 symlink that points at a directory', async () => {
    write('keep.json5', {
      coaches: [
        { name: 'Keep', externalIds: [{ system: 'Name', id: 'name:k' }] },
      ],
    });
    mkdirSync(join(dir, 'a-real-dir'));
    symlinkSync(join(dir, 'a-real-dir'), join(dir, 'dir-link.json5'));

    const data = await reader.read(dir);

    expect(data.coaches.map((c) => c.name)).toEqual(['Keep']);
  });

  it('ignores a broken .json5 symlink', async () => {
    write('keep.json5', {
      coaches: [
        { name: 'Keep', externalIds: [{ system: 'Name', id: 'name:k' }] },
      ],
    });
    symlinkSync(join(dir, 'does-not-exist'), join(dir, 'broken-link.json5'));

    const data = await reader.read(dir);

    expect(data.coaches.map((c) => c.name)).toEqual(['Keep']);
  });

  it('propagates a stat() failure that is not a broken symlink', async () => {
    // A symlink loop makes stat() fail with ELOOP, not ENOENT -- only a
    // broken symlink's ENOENT is meant to be silently skipped; every other
    // stat() failure (permission errors, I/O errors, loops) must propagate
    // rather than be treated as "just not a file".
    symlinkSync(join(dir, 'b.json5'), join(dir, 'a.json5'));
    symlinkSync(join(dir, 'a.json5'), join(dir, 'b.json5'));

    await expect(reader.read(dir)).rejects.toThrow();
  });

  it.each(['read', 'readRaw'] as const)(
    '%s passes on a parse failure unchanged',
    async (method) => {
      write('bad.json5', undefined);
      const failure = new Error('Failed to parse bad.json5: unexpected end');
      layout.readJson5
        .calledWith(join(dir, 'bad.json5'))
        .mockRejectedValue(failure);

      await expect(reader[method](dir)).rejects.toBe(failure);
    },
  );

  it('reports a shape failure as invalid and keeps the schema error as its cause', async () => {
    write('bad.json5', { coaches: [{ name: 'NoIds', externalIds: [] }] });

    const error = await reader.read(dir).catch((e: unknown) => e);

    expect((error as Error).message).toMatch(
      new RegExp(
        `^Invalid manual data file ${RegExp.escape(join(dir, 'bad.json5'))}: .+`,
        'v',
      ),
    );
    expect((error as Error).cause).toBeInstanceOf(ZodError);
  });

  it('throws with the file path when a file has an invalid shape', async () => {
    write('bad.json5', { coaches: [{ name: 'NoIds', externalIds: [] }] });
    await expect(reader.read(dir)).rejects.toThrow(join(dir, 'bad.json5'));
  });

  it('rejects when the directory does not exist', async () => {
    await expect(reader.read(join(dir, 'nope'))).rejects.toThrow();
  });

  it('pools the competitions section across files', async () => {
    write('a.json5', {
      competitions: [
        {
          name: 'A',
          type: 'cup',
          era: { system: 'Name', id: 'name:e' },
          externalIds: [{ system: 'Name', id: 'name:a' }],
        },
      ],
    });
    write('b.json5', {
      competitions: [
        {
          name: 'B',
          type: 'season',
          era: { system: 'Name', id: 'name:e' },
          externalIds: [{ system: 'Name', id: 'name:b' }],
        },
      ],
    });

    const data = await reader.read(dir);

    expect(data.competitions.map((c) => c.name)).toEqual(['A', 'B']);
  });

  it('pools the trophies section across files', async () => {
    write('a.json5', {
      trophies: [
        {
          name: 'Chaos Cup',
          recipientKind: 'team',
          awardRuleKind: 'direct_source',
          externalIds: [{ system: 'Name', id: 'name:chaos-cup' }],
        },
      ],
    });
    write('b.json5', {
      trophies: [
        {
          name: 'Season MVP',
          recipientKind: 'player',
          awardRuleKind: 'manual',
          externalIds: [{ system: 'Name', id: 'name:season-mvp' }],
        },
      ],
    });

    const data = await reader.read(dir);

    expect(data.trophies).toHaveLength(2);
    expect(data.trophies.map((t) => t.name)).toEqual([
      'Chaos Cup',
      'Season MVP',
    ]);
  });

  it('pools the competitionGroups section across files', async () => {
    write('a.json5', {
      competitionGroups: [
        {
          name: 'Major Season',
          league: { system: 'Name', id: 'name:major' },
          namePattern: '^Major Season$',
        },
      ],
    });
    write('b.json5', {
      competitionGroups: [
        {
          name: 'Korpen',
          league: { system: 'Name', id: 'name:korpen' },
          namePattern: '^Korpen$',
        },
      ],
    });

    const data = await reader.read(dir);

    expect(data.competitionGroups).toHaveLength(2);
    expect(data.competitionGroups.map((g) => g.name)).toEqual([
      'Major Season',
      'Korpen',
    ]);
  });

  it('pools the positionRulesSetSkillCategories section across files', async () => {
    write('a.json5', {
      positionRulesSetSkillCategories: [
        {
          position: { system: 'Name', id: 'Human: Lineman' },
          rulesSet: { system: 'Name', id: 'CRP' },
          primary: ['general'],
          secondary: ['agility'],
        },
      ],
    });
    write('b.json5', {
      positionRulesSetSkillCategories: [
        {
          position: { system: 'Name', id: 'Human: Blitzer' },
          rulesSet: { system: 'Name', id: 'CRP' },
          primary: ['general', 'strength'],
          secondary: [],
        },
      ],
    });

    const data = await reader.read(dir);

    expect(
      data.positionRulesSetSkillCategories.map((c) => c.position.id),
    ).toEqual(['Human: Lineman', 'Human: Blitzer']);
  });

  it('pools the advancementCosts section across files', async () => {
    write('a.json5', {
      advancementCosts: [
        {
          rulesSet: { system: 'Name', id: 'CRP' },
          advancementNumber: 1,
          advancementKind: 'table_roll',
          sppCost: 6,
        },
      ],
    });
    write('b.json5', {
      advancementCosts: [
        {
          rulesSet: { system: 'Name', id: 'CRP' },
          advancementNumber: 2,
          advancementKind: 'table_roll',
          sppCost: 10,
        },
      ],
    });

    const data = await reader.read(dir);

    expect(data.advancementCosts.map((c) => c.sppCost)).toEqual([6, 10]);
  });

  it('keeps the league and skill of an advancementCosts entry when pooling', async () => {
    write('a.json5', {
      advancementCosts: [
        {
          rulesSet: { system: 'Name', id: 'CRP' },
          league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
          advancementNumber: 7,
          advancementKind: 'granted_skill',
          skill: { system: 'Name', id: 'Fan Favourite' },
          sppCost: 125,
        },
      ],
    });

    const cost = defined((await reader.read(dir)).advancementCosts[0]);

    expect(cost.league).toEqual({ system: 'tloeg.bbleague.se', id: 'tLoEG' });
    expect(cost.skill).toEqual({ system: 'Name', id: 'Fan Favourite' });
  });

  it('pools the keywords section across files', async () => {
    write('a.json5', {
      keywords: [
        {
          name: 'Goblin',
          kind: 'species',
          externalIds: [{ system: 'Name', id: 'Goblin' }],
        },
      ],
    });
    write('b.json5', {
      keywords: [
        {
          name: 'Big Guy',
          kind: 'positional',
          externalIds: [{ system: 'Name', id: 'Big Guy' }],
        },
      ],
    });

    const data = await reader.read(dir);

    expect(data.keywords).toHaveLength(2);
    expect(data.keywords.map((k) => k.name)).toEqual(['Goblin', 'Big Guy']);
  });

  it('pools the lastingInjuryRepairs section across files', async () => {
    write('a.json5', {
      lastingInjuryRepairs: [{ player: { system: 'tourplay.net', id: '1' } }],
    });
    write('b.json5', {
      lastingInjuryRepairs: [{ player: { system: 'tourplay.net', id: '2' } }],
    });

    const data = await reader.read(dir);

    expect(data.lastingInjuryRepairs.map((r) => r.player.id)).toEqual([
      '1',
      '2',
    ]);
  });

  describe('readRaw', () => {
    it('pools the parsed sections of every file, in filename order', async () => {
      write('b.json5', {
        coaches: [
          { name: 'Sue', externalIds: [{ system: 'Name', id: 'name:sue' }] },
        ],
      });
      write('a.json5', {
        coaches: [
          { name: 'Bob', externalIds: [{ system: 'Name', id: 'name:bob' }] },
        ],
      });

      expect(await reader.readRaw(dir)).toEqual({
        coaches: [
          { name: 'Bob', externalIds: [{ system: 'Name', id: 'name:bob' }] },
          { name: 'Sue', externalIds: [{ system: 'Name', id: 'name:sue' }] },
        ],
      });
    });

    it('adds none of the schema defaults', async () => {
      write('races.json5', {
        races: [{ name: 'Orc', externalIds: [{ system: 'Name', id: 'Orc' }] }],
      });

      expect(await reader.readRaw(dir)).toEqual({
        races: [{ name: 'Orc', externalIds: [{ system: 'Name', id: 'Orc' }] }],
      });
    });

    it('still rejects an invalid file shape', async () => {
      write('bad.json5', { notASection: [] });

      await expect(reader.readRaw(dir)).rejects.toThrow(
        /Invalid manual data file/v,
      );
    });
  });
});
