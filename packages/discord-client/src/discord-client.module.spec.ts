import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { BotIdentityService } from './bot-identity.service';
import { ChannelMessageService } from './channel-message.service';
import { ChannelSetupCheckService } from './channel-setup-check.service';
import {
  installDiscordJsMocks,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DISCORD_GATEWAY_CLIENT } from './gateway-client';
import {
  ADMIN_COMMAND_ROLE_ID,
  DEBUG_COMMAND_ROLE_ID,
  DiscordClientModule,
  DiscordClientService,
  DiscordRestFactoryModule,
  DiscordRestFactoryService,
  UserDisplayNameService,
} from './index';

describe('DiscordClientModule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installDiscordJsMocks();
  });

  afterEach(() => {
    resetDiscordJsMocks();
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides DiscordRestFactoryService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(DiscordRestFactoryService)).toBeInstanceOf(
      DiscordRestFactoryService,
    );
  });

  it('provides DiscordRestFactoryService through DiscordRestFactoryModule alone', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DiscordRestFactoryModule],
    }).compile();

    expect(moduleRef.get(DiscordRestFactoryService)).toBeInstanceOf(
      DiscordRestFactoryService,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides ChannelMessageService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(ChannelMessageService)).toBeInstanceOf(
      ChannelMessageService,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides BotIdentityService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(BotIdentityService)).toBeInstanceOf(
      BotIdentityService,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides ChannelSetupCheckService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(ChannelSetupCheckService)).toBeInstanceOf(
      ChannelSetupCheckService,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides the gateway client via %s', async (_name, module) => {
    const discord = installDiscordJsMocks();
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(DISCORD_GATEWAY_CLIENT, { strict: false })).toBe(
      discord.client,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides DiscordClientService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(DiscordClientService)).toBeInstanceOf(
      DiscordClientService,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides UserDisplayNameService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(UserDisplayNameService)).toBeInstanceOf(
      UserDisplayNameService,
    );
  });

  it('provides the debug role id from the async factory', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DiscordClientModule.forRootAsync({
          useFactory: () => 'tkn',
          useDebugRoleIdFactory: () => 'role-1',
        }),
      ],
    }).compile();
    expect(moduleRef.get(DEBUG_COMMAND_ROLE_ID)).toBe('role-1');
  });

  it('provides the debug role id given to forRoot', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DiscordClientModule.forRoot({ token: 'tkn', debugRoleId: 'role-1' }),
      ],
    }).compile();
    expect(moduleRef.get(DEBUG_COMMAND_ROLE_ID)).toBe('role-1');
  });

  it('provides the admin role id from the async factory', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DiscordClientModule.forRootAsync({
          useFactory: () => 'tkn',
          useAdminRoleIdFactory: () => 'admin-1',
        }),
      ],
    }).compile();
    expect(moduleRef.get(ADMIN_COMMAND_ROLE_ID)).toBe('admin-1');
  });

  it('provides the admin role id given to forRoot', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DiscordClientModule.forRoot({ token: 'tkn', adminRoleId: 'admin-1' }),
      ],
    }).compile();
    expect(moduleRef.get(ADMIN_COMMAND_ROLE_ID)).toBe('admin-1');
  });

  it('leaves the admin role id unset when forRootAsync has no admin factory', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' })],
    }).compile();
    expect(moduleRef.get(ADMIN_COMMAND_ROLE_ID)).toBeUndefined();
  });
});
