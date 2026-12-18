import type { InteractionReplyOptions } from 'discord.js';
import { describe, expect, it } from 'vitest';

import { makeTpLinks } from '../../tp-links/tp-links-mock.test-helpers';
import {
  gougedEye,
  griff,
  makePlayerDeath,
  makePlayers,
  makeService,
} from './player-deepdive.test-helpers';

function descriptionOf(reply: string | InteractionReplyOptions): string {
  if (typeof reply === 'string') {
    throw new Error(`Expected an embed reply, got: ${reply}`);
  }
  return (reply.embeds?.[0] as { description: string }).description;
}

describe('PlayerDeepdiveService Show in TP link', () => {
  it("ends with a link to the player's team era roster", async () => {
    const { service, tpLinks } = await makeService({
      players: makePlayers({ player: griff }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([[griff.teamEraId, ['https://tp.example/r']]]),
      }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description.split('\n').slice(-2)).toEqual([
      '',
      '[Show in TP](https://tp.example/r)',
    ]);
    expect(tpLinks.teamEraLinks).toHaveBeenCalledWith([griff.teamEraId]);
  });

  it('shows no link when the team era has none', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
    });

    expect(descriptionOf(await service.resolve(1))).not.toContain('Show in TP');
  });

  it.each(['retired', 'dead'] as const)(
    'shows no link and looks up none for a %s player',
    async (status) => {
      const { service, tpLinks } = await makeService({
        players: makePlayers({ player: { ...griff, status } }),
      });

      expect(descriptionOf(await service.resolve(1))).not.toContain(
        'Show in TP',
      );
      expect(tpLinks.teamEraLinks).not.toHaveBeenCalled();
    },
  );

  it('shows no link and looks up none when a death is recorded in match events', async () => {
    const { service, tpLinks } = await makeService({
      players: makePlayers({ player: { ...griff, status: null } }),
      playerDeath: makePlayerDeath({
        kind: 'team',
        ...gougedEye,
        viaFoul: false,
      }),
    });

    expect(descriptionOf(await service.resolve(1))).not.toContain('Show in TP');
    expect(tpLinks.teamEraLinks).not.toHaveBeenCalled();
  });

  it.each(['active', 'temporarily_retired', null] as const)(
    'still links a %s player',
    async (status) => {
      const { service, tpLinks } = await makeService({
        players: makePlayers({ player: { ...griff, status } }),
      });

      await service.resolve(1);

      expect(tpLinks.teamEraLinks).toHaveBeenCalledWith([griff.teamEraId]);
    },
  );

  it('drops the link when the description has no room for it', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [griff.teamEraId, [`https://tp.example/${'a'.repeat(4100)}`]],
        ]),
      }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description).not.toContain('Show in TP');
    expect(description.endsWith('…')).toBe(false);
  });

  it('links every roster of a team era with several, lettered', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [griff.teamEraId, ['https://tp.example/a', 'https://tp.example/b']],
        ]),
      }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description.split('\n').slice(-2)).toEqual([
      '',
      'Show in TP: [Roster A](https://tp.example/a) · [Roster B](https://tp.example/b)',
    ]);
  });

  it('drops every link when only some of them would fit', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [
            griff.teamEraId,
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
    expect(description).not.toContain('Roster A');
    expect(description.endsWith('…')).toBe(false);
  });
});
