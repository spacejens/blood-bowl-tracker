import {
  ADMIN_COMMAND_ROLE_ID,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import { Test } from '@nestjs/testing';
import type { ChatInputCommandInteraction } from 'discord.js';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { NominationRemoverService } from './nomination-remover.service';

const member = { roles: [] };
const interaction = {
  user: { id: '111' },
  member,
} as unknown as ChatInputCommandInteraction;

/** The service of a deployment whose admin role is `adminRoleId`, if any. */
async function makeService(adminRoleId: string | undefined): Promise<{
  service: NominationRemoverService;
  memberRoleAccess: MockProxy<MemberRoleAccessService>;
}> {
  const memberRoleAccess = mock<MemberRoleAccessService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationRemoverService,
      { provide: MemberRoleAccessService, useValue: memberRoleAccess },
      { provide: ADMIN_COMMAND_ROLE_ID, useValue: adminRoleId },
    ],
  }).compile();
  return { service: moduleRef.get(NominationRemoverService), memberRoleAccess };
}

describe('NominationRemoverService', () => {
  it('makes everyone an administrator when no role is configured', async () => {
    const { service, memberRoleAccess } = await makeService(undefined);

    expect(service.of(interaction)).toEqual({
      discordUserId: '111',
      isAdmin: true,
    });
    expect(memberRoleAccess.hasRole).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'follows the configured role (held: %s)',
    async (isAdmin) => {
      const { service, memberRoleAccess } = await makeService('role-1');
      memberRoleAccess.hasRole.mockReturnValue(isAdmin);

      expect(service.of(interaction)).toEqual({
        discordUserId: '111',
        isAdmin,
      });
      expect(memberRoleAccess.hasRole).toHaveBeenCalledWith(member, 'role-1');
    },
  );
});
