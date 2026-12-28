import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { NOMINATIONS_NONE_MESSAGE } from '../../error-messages';
import { PlayerContextService } from '../../insights/player-context.service';
import { passthroughPlayerContext } from '../../insights/player-context-mock.test-helpers';
import { nominationDetail } from '../../nominations/nomination.test-helpers';
import { NominationListPagesService } from './nomination-list-pages.service';
import { NominationListReplyService } from './nomination-list-reply.service';

const none = {
  content: NOMINATIONS_NONE_MESSAGE,
  flags: MessageFlags.Ephemeral,
};

describe('NominationListReplyService', () => {
  let service: NominationListReplyService;
  let nominations: MockProxy<NominationsQueriesService>;
  let pages: MockProxy<NominationListPagesService>;

  beforeEach(async () => {
    nominations = mock<NominationsQueriesService>();
    nominations.listByCompetition.mockResolvedValue([nominationDetail()]);
    pages = mock<NominationListPagesService>();
    pages.buildPages.mockReturnValue(['one', 'two', 'three']);
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationListReplyService,
        { provide: NominationsQueriesService, useValue: nominations },
        {
          provide: PlayerContextService,
          useValue: passthroughPlayerContext(' (Blitzer)'),
        },
        { provide: NominationListPagesService, useValue: pages },
      ],
    }).compile();
    service = moduleRef.get(NominationListReplyService);
  });

  it('shows a page with its buttons, notifying nobody', async () => {
    const reply = await service.buildReply(32, 2);

    expect(nominations.listByCompetition).toHaveBeenCalledWith(32);
    expect(pages.buildPages).toHaveBeenCalledWith([
      { ...nominationDetail(), contextSuffix: ' (Blitzer)' },
    ]);
    expect(reply).toMatchObject({
      embeds: [
        {
          title: 'Nominations for Major Season 32',
          description: 'two',
          footer: { text: 'Page 2/3' },
        },
      ],
      components: [
        {
          components: [
            {
              label: 'Previous',
              custom_id: 'nominations:page:32:1',
              disabled: false,
            },
            {
              label: 'Next',
              custom_id: 'nominations:page:32:3',
              disabled: false,
            },
          ],
        },
      ],
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    });
  });

  it.each([
    [0, 'Page 1/3', [true, false]],
    [1, 'Page 1/3', [true, false]],
    [3, 'Page 3/3', [false, true]],
    [9, 'Page 3/3', [false, true]],
  ])('answers page %s with %s', async (page, text, disabled) => {
    await expect(service.buildReply(32, page)).resolves.toMatchObject({
      embeds: [{ footer: { text } }],
      components: [
        { components: disabled.map((value) => ({ disabled: value })) },
      ],
    });
  });

  it('says so when the competition has no nominations', async () => {
    nominations.listByCompetition.mockResolvedValue([]);
    pages.buildPages.mockReturnValue([]);

    await expect(service.buildReply(32, 1)).resolves.toEqual(none);
  });

  it('reads nothing for a competition that is no id', async () => {
    pages.buildPages.mockReturnValue([]);

    await expect(service.buildReply(undefined, 1)).resolves.toEqual(none);
    expect(nominations.listByCompetition).not.toHaveBeenCalled();
  });
});
