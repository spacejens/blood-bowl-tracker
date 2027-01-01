import { Test } from '@nestjs/testing';
import { ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { EntityComponentsService } from '../entity-components.service';
import {
  CANNED_COMPONENTS,
  cannedEntityComponents,
  componentEntry,
} from '../entity-components-mock.test-helpers';
import { TpLinkLineService } from '../tp-links/tp-link-line.service';
import { GRIFF_CONTEXT, nominationDetail } from './nomination.test-helpers';
import { NominationMessageService } from './nomination-message.service';
import { NominationTextService } from './nomination-text.service';

const NO_TP_URLS = { rosterUrls: [], matchUrl: undefined };

describe('NominationMessageService', () => {
  let service: NominationMessageService;
  let entityComponents: MockProxy<EntityComponentsService>;

  beforeEach(async () => {
    entityComponents = cannedEntityComponents();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationMessageService,
        NominationTextService,
        { provide: EntityComponentsService, useValue: entityComponents },
        TpLinkLineService,
      ],
    }).compile();
    service = moduleRef.get(NominationMessageService);
  });

  it('shows the nomination and lets it notify nobody', async () => {
    const nomination = nominationDetail({
      matchName: 'Final',
      matchPlayedAt: new Date('2026-12-01T18:00:00Z'),
      reason: 'Three\ntouchdowns, @everyone',
    });

    const body = await service.build(nomination, GRIFF_CONTEXT, NO_TP_URLS);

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
        ...CANNED_COMPONENTS,
      ],
    });
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      componentEntry(
        PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        String(nomination.playerId),
        'Griff',
      ),
    ]);
  });

  it('leaves out a missing match and missing context', async () => {
    const text = JSON.stringify(
      await service.build(nominationDetail(), undefined, NO_TP_URLS),
    );

    expect(text).toContain('"## Nominated: Griff"');
    expect(text).not.toContain('Match:');
  });

  it('ends with the TP links, after a blank line', async () => {
    const text = JSON.stringify(
      await service.build(nominationDetail(), GRIFF_CONTEXT, {
        rosterUrls: ['https://tp.example/r'],
        matchUrl: 'https://tp.example/m',
      }),
    );

    expect(text).toContain(
      String.raw`Nominated by: <@111>\n\nShow in TP: [Roster](https://tp.example/r) · [Match](https://tp.example/m)"`,
    );
  });
});
