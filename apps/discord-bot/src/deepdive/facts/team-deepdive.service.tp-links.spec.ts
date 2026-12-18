import type { InteractionReplyOptions } from 'discord.js';
import { describe, expect, it } from 'vitest';

import { passthroughLeaderboard } from '../../insights/leaderboard-mock.test-helpers';
import { makeTpLinks } from '../../tp-links/tp-links-mock.test-helpers';
import { grinders, makeService, makeTeams } from './team-deepdive.test-helpers';

const ERAS = [
  { id: 3, name: 'BB2016', teamEraId: 30 },
  { id: 4, name: 'BB2020', teamEraId: 40 },
];

function descriptionOf(reply: string | InteractionReplyOptions): string {
  if (typeof reply === 'string') {
    throw new Error(`Expected an embed reply, got: ${reply}`);
  }
  return (reply.embeds?.[0] as { description: string }).description;
}

describe('TeamDeepdiveService Show in TP line', () => {
  it('ends with one link per linked team era, newest era first', async () => {
    const { service, tpLinks } = await makeService({
      teams: makeTeams({ team: grinders, eras: ERAS }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [30, ['https://tp.example/roster/a']],
          [40, ['https://tp.example/roster/b']],
        ]),
      }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description.split('\n').slice(-2)).toEqual([
      '',
      'Show in TP: [BB2020](https://tp.example/roster/b) · [BB2016](https://tp.example/roster/a)',
    ]);
    expect(tpLinks.teamEraLinks).toHaveBeenCalledWith([30, 40]);
  });

  it('leaves out an era without a link', async () => {
    const { service } = await makeService({
      teams: makeTeams({ team: grinders, eras: ERAS }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([[30, ['https://tp.example/roster/a']]]),
      }),
    });

    expect(
      descriptionOf(await service.resolve(1))
        .split('\n')
        .at(-1),
    ).toBe('Show in TP: [BB2016](https://tp.example/roster/a)');
  });

  it('shows no line when no team era has a link', async () => {
    const { service } = await makeService({
      teams: makeTeams({ team: grinders, eras: ERAS }),
    });

    expect(descriptionOf(await service.resolve(1))).not.toContain('Show in TP');
  });

  it('shows the line on a team that has played', async () => {
    const { service } = await makeService({
      teams: makeTeams({
        team: grinders,
        eras: ERAS,
        span: { start: '2021-09-01', end: '2023-06-10' },
      }),
      leaderboard: passthroughLeaderboard(),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([[40, ['https://tp.example/roster/b']]]),
      }),
    });

    expect(
      descriptionOf(await service.resolve(1))
        .split('\n')
        .at(-1),
    ).toBe('Show in TP: [BB2020](https://tp.example/roster/b)');
  });

  it('drops the line when the description has no room for it', async () => {
    const { service } = await makeService({
      teams: makeTeams({ team: grinders, eras: ERAS }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [40, [`https://tp.example/${'a'.repeat(4100)}`]],
        ]),
      }),
    });

    expect(descriptionOf(await service.resolve(1))).not.toContain('Show in TP');
  });

  it('letters each roster of a team era with several, by its era', async () => {
    const { service } = await makeService({
      teams: makeTeams({ team: grinders, eras: ERAS }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [30, ['https://tp.example/roster/a']],
          [
            40,
            ['https://tp.example/roster/b1', 'https://tp.example/roster/b2'],
          ],
        ]),
      }),
    });

    expect(
      descriptionOf(await service.resolve(1))
        .split('\n')
        .at(-1),
    ).toBe(
      'Show in TP: [BB2020 (A)](https://tp.example/roster/b1) · [BB2020 (B)](https://tp.example/roster/b2) · [BB2016](https://tp.example/roster/a)',
    );
  });

  it('drops the whole line when only some of its links would fit', async () => {
    const { service } = await makeService({
      teams: makeTeams({ team: grinders, eras: ERAS }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [
            40,
            [
              `https://tp.example/${'a'.repeat(2500)}`,
              `https://tp.example/${'b'.repeat(2500)}`,
            ],
          ],
        ]),
      }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description).not.toContain('Show in TP');
    expect(description).not.toContain('BB2020 (A)');
  });
});
