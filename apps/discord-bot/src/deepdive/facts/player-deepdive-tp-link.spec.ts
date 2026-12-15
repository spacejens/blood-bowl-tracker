import type { InteractionReplyOptions } from 'discord.js';
import { describe, expect, it } from 'vitest';

import { makeTpLinks } from '../../tp-links/tp-links-mock.test-helpers';
import {
  griff,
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
        teamEraLinks: new Map([[griff.teamEraId, 'https://tp.example/r']]),
      }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description.split('\n').at(-1)).toBe(
      '[Show in TP](https://tp.example/r)',
    );
    expect(tpLinks.teamEraLinks).toHaveBeenCalledWith([griff.teamEraId]);
  });

  it('shows no link when the team era has none', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
    });

    expect(descriptionOf(await service.resolve(1))).not.toContain('Show in TP');
  });

  it('drops the link when the description has no room for it', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
      tpLinks: makeTpLinks({
        teamEraLinks: new Map([
          [griff.teamEraId, `https://tp.example/${'a'.repeat(4100)}`],
        ]),
      }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description).not.toContain('Show in TP');
    expect(description.endsWith('…')).toBe(false);
  });
});
