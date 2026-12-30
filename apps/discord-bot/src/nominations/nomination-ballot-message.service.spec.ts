import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpLinkLineService } from '../tp-links/tp-link-line.service';
import { ballotNomination } from './nomination.test-helpers';
import { NominationBallotLayoutService } from './nomination-ballot-layout.service';
import type { BallotContent } from './nomination-ballot-message.service';
import { NominationBallotMessageService } from './nomination-ballot-message.service';
import { NominationTextService } from './nomination-text.service';

const running = {
  status: 'running',
  endsAt: new Date('2026-12-29T12:00:00Z'),
} as const;
const content: BallotContent = {
  competitionId: 32,
  round: 'voting',
  competitionName: 'Major Season 32',
  candidates: [
    {
      playerName: 'Griff',
      context: undefined,
      rosterUrls: [],
      nominations: [ballotNomination()],
    },
  ],
};
const long: BallotContent = {
  ...content,
  candidates: Array.from({ length: 20 }, (_, index) => ({
    playerName: `Player ${index}`,
    context: undefined,
    rosterUrls: [],
    nominations: [ballotNomination({ reason: '*'.repeat(500) })],
  })),
};

const TP = 'https://tp.example/blood-bowl/';
const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
/** `rosters` links for each player, and a match link for each nomination. */
const longWithLinks = (rosters: number): BallotContent => ({
  ...long,
  candidates: long.candidates.map((candidate) => ({
    ...candidate,
    context: 'Blitzer, Reikland Reavers',
    rosterUrls: Array.from({ length: rosters }, () => `${TP}roster/${UUID}`),
    nominations: candidate.nominations.map((nomination) => ({
      ...nomination,
      matchId: 9,
      matchName: 'Reavers vs Orcs',
      matchPlayedAt: new Date('2026-12-01T12:00:00Z'),
      matchUrl: `${TP}tloegbbl-sasong-30/match/${UUID}`,
    })),
  })),
});

describe('NominationBallotMessageService', () => {
  let service: NominationBallotMessageService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationBallotMessageService,
        NominationBallotLayoutService,
        NominationTextService,
        TpLinkLineService,
      ],
    }).compile();
    service = moduleRef.get(NominationBallotMessageService);
  });

  it('shows the candidates, the closing time and a red Vote button', () => {
    expect(service.build(content, running)).toEqual([
      {
        flags: MessageFlags.IsComponentsV2,
        allowed_mentions: { parse: [] },
        components: [
          {
            type: ComponentType.Container,
            accent_color: 0xf1c40f,
            components: [
              {
                type: ComponentType.TextDisplay,
                content:
                  '## 🗳️ Season MVP ballot\n**Major Season 32**\nRead the nominations, then vote for one player at the end.',
              },
              { type: ComponentType.Separator },
              {
                type: ComponentType.TextDisplay,
                content: '### Griff\n- Three touchdowns\n  Nominated by <@111>',
              },
              { type: ComponentType.Separator },
              {
                type: ComponentType.TextDisplay,
                content: expect.stringMatching(
                  /^Voting closes <t:1798545600:/v,
                ) as unknown,
              },
              {
                type: ComponentType.ActionRow,
                components: [
                  {
                    type: ComponentType.Button,
                    style: ButtonStyle.Danger,
                    label: 'Vote 🗳️',
                    custom_id: 'nomination-vote:open:32:voting',
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
  });

  it('takes the button away once voting is over', () => {
    const [body] = service.build(content, { status: 'over' });

    const text = JSON.stringify(body);
    expect(text).toContain('**Voting is over.**');
    expect(text).not.toContain('custom_id');
  });

  it('says on every part that voting is over', () => {
    const parts = service
      .build(long, { status: 'over' })
      .map((b) => JSON.stringify(b));

    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part).toContain('**Voting is over.**');
      expect(part).not.toContain('custom_id');
    }
  });

  it('numbers the parts and puts the button on the last one only', () => {
    const parts = service.build(long, running).map((b) => JSON.stringify(b));

    expect(parts.length).toBeGreaterThan(1);
    for (const [index, part] of parts.entries()) {
      expect(part).toContain(`Part ${index + 1} of ${parts.length}`);
      expect(part.includes('custom_id')).toBe(index === parts.length - 1);
      expect(part.includes('Voting closes')).toBe(index === parts.length - 1);
    }
  });

  it.each([
    ['no links', long],
    ['links', longWithLinks(1)],
    ['links to several rosters', longWithLinks(4)],
  ])(
    "keeps every part within Discord's 4000 characters of text, with %s",
    (_label, ballot) => {
      const bodies = service.build(
        { ...ballot, competitionName: '*'.repeat(255), round: 'revote' },
        running,
      );

      expect(JSON.stringify(bodies).includes(TP)).toBe(ballot !== long);

      for (const body of bodies) {
        const [container] = defined(body.components);
        if (container?.type !== ComponentType.Container) {
          throw new Error('Expected a container');
        }
        const length = container.components
          .map((c) => (c.type === ComponentType.TextDisplay ? c.content : ''))
          .join('').length;
        expect(length).toBeLessThanOrEqual(4000);
      }
    },
  );

  it('says that a re-vote is one', () => {
    const revote = { ...content, round: 'revote' } as const;

    expect(JSON.stringify(service.build(revote, running))).toContain(
      '## 🗳️ Season MVP ballot: re-vote',
    );
    expect(service.title(revote)).toBe('Season MVP re-vote: Major Season 32');
    expect(service.title(content)).toBe('Season MVP vote: Major Season 32');
  });

  it('is one message when no candidate is left', () => {
    const bodies = service.build({ ...content, candidates: [] }, running);

    expect(bodies).toHaveLength(1);
    expect(JSON.stringify(bodies)).toContain('No nominations are left.');
  });
});
