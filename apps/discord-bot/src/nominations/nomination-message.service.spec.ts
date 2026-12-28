import { Test } from '@nestjs/testing';
import { ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { GRIFF_CONTEXT, nominationDetail } from './nomination.test-helpers';
import { NominationMessageService } from './nomination-message.service';
import { NominationTextService } from './nomination-text.service';

describe('NominationMessageService', () => {
  let service: NominationMessageService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NominationMessageService, NominationTextService],
    }).compile();
    service = moduleRef.get(NominationMessageService);
  });

  it('shows the nomination and lets it notify nobody', () => {
    const body = service.build(
      nominationDetail({
        matchName: 'Final',
        matchPlayedAt: new Date('2026-12-01T18:00:00Z'),
        reason: 'Three\ntouchdowns, @everyone',
      }),
      GRIFF_CONTEXT,
    );

    expect(body).toEqual({
      flags: MessageFlags.IsComponentsV2,
      allowed_mentions: { parse: [] },
      components: [
        {
          type: ComponentType.Container,
          components: [
            {
              type: ComponentType.TextDisplay,
              content:
                '## Nominated: Griff\nBlitzer, Reikland Reavers, Human, BB2020, Roze-El',
            },
            { type: ComponentType.Separator },
            {
              type: ComponentType.TextDisplay,
              content:
                'Competition: Major Season 32\nMatch: Final (2026-12-01)\nReason: Three touchdowns, @everyone\nNominated by: <@111>',
            },
          ],
        },
      ],
    });
  });

  it('leaves out a missing match and missing context', () => {
    const text = JSON.stringify(service.build(nominationDetail(), undefined));

    expect(text).toContain('"## Nominated: Griff"');
    expect(text).not.toContain('Match:');
  });
});
