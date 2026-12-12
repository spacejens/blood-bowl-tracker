import type { InteractionReplyOptions } from 'discord.js';
import { describe, expect, it } from 'vitest';

import {
  griff,
  makeBountySection,
  makePlayers,
  makeService,
} from './player-deepdive.test-helpers';

const LINE = 'Bounty: [50,000 gp](https://discord.com/channels/100/200/300)';

/** Griff with a lasting injury, so the condition lines follow the header. */
const injured = { ...griff, missNextGame: true };

/**
 * The embed description of a resolved reply. Throws for a plain string reply
 * (a timeout or not-found message) rather than returning '', so a
 * `not.toContain(...)` assertion cannot pass vacuously.
 */
function descriptionOf(reply: string | InteractionReplyOptions): string {
  if (typeof reply === 'string') {
    throw new Error(`Expected an embed reply, got the plain string: ${reply}`);
  }
  return (
    (reply.embeds?.[0] as { description?: string } | undefined)?.description ??
    ''
  );
}

describe('PlayerDeepdiveService bounty line', () => {
  it('shows the line right after the status line, before the condition lines', async () => {
    const { service, bountySection } = await makeService({
      players: makePlayers({ player: injured }),
      bountySection: makeBountySection(LINE),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description).toContain(
      `Status: Unknown\n${LINE}\n\nLasting injuries: Miss next game`,
    );
    expect(bountySection.build).toHaveBeenCalledWith(1);
  });

  it('shows no line when the section has none', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: injured }),
    });

    const description = descriptionOf(await service.resolve(1));

    expect(description).toContain(
      'Status: Unknown\n\nLasting injuries: Miss next game',
    );
    expect(description).not.toContain('Bounty');
  });
});
