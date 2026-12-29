import type { VotingRound } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import type {
  APIComponentInContainer,
  RESTPostAPIChannelMessageJSONBody,
} from 'discord.js';
import { ButtonStyle, ComponentType, MessageFlags } from 'discord.js';

import type { BallotCandidate } from './nomination-ballot-layout.service';
import { NominationBallotLayoutService } from './nomination-ballot-layout.service';
import { NominationTextService } from './nomination-text.service';
import { VOTE_OPEN_CUSTOM_ID_PREFIX } from './nomination-vote-custom-ids';

/** What a ballot shows, apart from how it ends. */
export interface BallotContent extends VotingRound {
  competitionName: string;
  candidates: BallotCandidate[];
}

/** How the ballot ends: with the deadline and a button, or by saying it is over. */
export type BallotEnding =
  { status: 'running'; endsAt: Date } | { status: 'over' };

/** Gold, which no nomination post or announcement has. */
const ACCENT_COLOR = 0xf1c40f;
/** The emoji follows the text, as on the "Share publicly" button. */
const VOTE_BUTTON_LABEL = 'Vote 🗳️';

/**
 * A round's ballot as Components V2 messages: as many parts as Discord's
 * limits require. While voting runs, the last one says when it closes and has
 * the Vote button; once it is over, every one says so. Nobody is notified.
 *
 * Pure formatting whose collaborators are a pure chain, so specs pass them
 * real.
 */
@Injectable()
export class NominationBallotMessageService {
  constructor(
    private readonly layout: NominationBallotLayoutService,
    private readonly text: NominationTextService,
  ) {}

  /** The title the ballot has as a post in a forum channel. */
  title({
    round,
    competitionName,
  }: Pick<BallotContent, 'round' | 'competitionName'>): string {
    return this.text.announcementTitle(
      round === 'revote' ? 'Season MVP re-vote' : 'Season MVP vote',
      competitionName,
    );
  }

  /** At least one message, in order. */
  build(
    content: BallotContent,
    ending: BallotEnding,
  ): RESTPostAPIChannelMessageJSONBody[] {
    const laidOut = this.layout.pages(content.candidates);
    const pages = laidOut.length > 0 ? laidOut : ['No nominations are left.'];
    return pages.map((page, index) => ({
      flags: MessageFlags.IsComponentsV2,
      allowed_mentions: { parse: [] },
      components: [
        {
          type: ComponentType.Container,
          accent_color: ACCENT_COLOR,
          components: [
            {
              type: ComponentType.TextDisplay,
              content: this.heading(content, index, pages.length),
            },
            { type: ComponentType.Separator },
            { type: ComponentType.TextDisplay, content: page },
            // A partly rebuilt ballot may be left with any of its parts, so
            // every one of them says that voting is over.
            ...(ending.status === 'over' || index === pages.length - 1
              ? this.ending(content, ending)
              : []),
          ],
        },
      ],
    }));
  }

  private heading(
    { round, competitionName }: BallotContent,
    index: number,
    total: number,
  ): string {
    return [
      `## 🗳️ Season MVP ballot${round === 'revote' ? ': re-vote' : ''}`,
      `**${this.text.literalMarkdown(competitionName)}**`,
      ...(total > 1 ? [`Part ${index + 1} of ${total}`] : []),
      ...(index > 0
        ? []
        : [
            round === 'revote'
              ? 'The vote was tied between these players. Vote again for one of them at the end.'
              : 'Read the nominations, then vote for one player at the end.',
          ]),
    ].join('\n');
  }

  private ending(
    { competitionId, round }: BallotContent,
    ending: BallotEnding,
  ): APIComponentInContainer[] {
    if (ending.status === 'over') {
      return [
        { type: ComponentType.Separator },
        { type: ComponentType.TextDisplay, content: '**Voting is over.**' },
      ];
    }
    return [
      { type: ComponentType.Separator },
      {
        type: ComponentType.TextDisplay,
        content: `Voting closes ${this.text.deadline(ending.endsAt)}. You can change your vote until then.`,
      },
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Danger,
            label: VOTE_BUTTON_LABEL,
            custom_id: `${VOTE_OPEN_CUSTOM_ID_PREFIX}${competitionId}:${round}`,
          },
        ],
      },
    ];
  }
}
