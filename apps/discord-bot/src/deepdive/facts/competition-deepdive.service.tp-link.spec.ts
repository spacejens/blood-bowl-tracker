import type { InteractionReplyOptions } from 'discord.js';
import { describe, expect, it } from 'vitest';

import { makeTpLinks } from '../../tp-links/tp-links-mock.test-helpers';
import {
  competitionHeader,
  makeCompetitions,
  makeService,
} from './competition-deepdive.test-helpers';

function descriptionOf(reply: string | InteractionReplyOptions): string {
  if (typeof reply === 'string') {
    throw new Error(`Expected an embed reply, got: ${reply}`);
  }
  return (reply.embeds?.[0] as { description: string }).description;
}

describe('CompetitionDeepdiveService Show in TP link', () => {
  it("ends with a link to the competition's TP page", async () => {
    const { service, tpLinks } = await makeService({
      competitions: makeCompetitions({ competition: competitionHeader() }),
      tpLinks: makeTpLinks({ competitionLink: 'https://tp.example/s30' }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description.split('\n').slice(-2)).toEqual([
      '',
      '[Show in TP](https://tp.example/s30)',
    ]);
    expect(tpLinks.competitionLink).toHaveBeenCalledWith(1);
  });

  it('shows no link without a TP slug', async () => {
    const { service } = await makeService({
      competitions: makeCompetitions({ competition: competitionHeader() }),
    });

    expect(descriptionOf(await service.resolve(1))).not.toContain('Show in TP');
  });

  it('drops the link when the description has no room for it', async () => {
    const { service } = await makeService({
      competitions: makeCompetitions({ competition: competitionHeader() }),
      tpLinks: makeTpLinks({
        competitionLink: `https://tp.example/${'a'.repeat(4100)}`,
      }),
    });

    expect(descriptionOf(await service.resolve(1))).not.toContain('Show in TP');
  });
});
