import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { BotIdentityService } from './bot-identity.service';
import { DISCORD_GATEWAY_CLIENT } from './gateway-client';

/** The service over a client that is logged in as `user`, or not at all. */
async function makeService(
  user: { id: string } | null,
): Promise<BotIdentityService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      BotIdentityService,
      { provide: DISCORD_GATEWAY_CLIENT, useValue: { user } },
    ],
  }).compile();
  return moduleRef.get(BotIdentityService);
}

describe('BotIdentityService', () => {
  it("returns the connected client's own user id", async () => {
    const service = await makeService({ id: '999' });

    expect(service.userId()).toBe('999');
  });

  it('throws before the client has connected', async () => {
    const service = await makeService(null);

    expect(() => service.userId()).toThrow(
      "The bot's own user id is unknown until it has connected to Discord",
    );
  });
});
