import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { DynamicModule, FactoryProvider, Global, Module } from '@nestjs/common';

import { AutoDeferralService } from './auto-deferral.service';
import { BotIdentityService } from './bot-identity.service';
import { ChannelMessageService } from './channel-message.service';
import { ChannelPostPermissionService } from './channel-post-permission.service';
import { ChannelSetupCheckService } from './channel-setup-check.service';
import { CommandDeferralService } from './command-deferral.service';
import {
  ADMIN_COMMAND_ROLE_ID,
  DEBUG_COMMAND_ROLE_ID,
  DISCORD_BOT_TOKEN,
  DiscordClientService,
} from './discord-client.service';
import { DiscordRestFactoryModule } from './discord-rest-factory.module';
import { createGatewayClient, DISCORD_GATEWAY_CLIENT } from './gateway-client';
import { HandledInteractionBuilderService } from './handled-interaction-builder.service';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import { MemberRoleAccessService } from './member-role-access.service';
import { ReplyProgressService } from './reply-progress.service';
import { ShareButtonService } from './share-button.service';
import { ShareReplyService } from './share-reply.service';
import { UserDisplayNameService } from './user-display-name.service';

export interface DiscordClientModuleOptions {
  token: string;
  /** Omitted means `debug`-restricted commands are not role-gated. */
  debugRoleId?: string;
  /** Omitted means `admin`-restricted commands are not role-gated. */
  adminRoleId?: string;
}

export interface DiscordClientModuleAsyncOptions {
  useFactory: FactoryProvider<string>['useFactory'];
  inject?: FactoryProvider<string>['inject'];
  /**
   * Resolves the role id `debug`-restricted commands require, sharing
   * `inject` with `useFactory`. Omitted means those commands are not
   * role-gated, so a consumer that does not care need not supply anything.
   */
  useDebugRoleIdFactory?: FactoryProvider<string | undefined>['useFactory'];
  /**
   * Resolves the role id `admin`-restricted commands require, sharing
   * `inject` with `useFactory`. Omitted means those commands are not
   * role-gated.
   */
  useAdminRoleIdFactory?: FactoryProvider<string | undefined>['useFactory'];
}

@Global()
@Module({})
export class DiscordClientModule {
  static forRoot(options: DiscordClientModuleOptions): DynamicModule {
    return {
      module: DiscordClientModule,
      imports: [DiscordRestFactoryModule],
      providers: [
        { provide: DISCORD_BOT_TOKEN, useValue: options.token },
        {
          provide: DEBUG_COMMAND_ROLE_ID,
          useValue: options.debugRoleId,
        },
        { provide: ADMIN_COMMAND_ROLE_ID, useValue: options.adminRoleId },
        MemberRoleAccessService,
        HandledInteractionBuilderService,
        ShareButtonService,
        ChannelPostPermissionService,
        ShareReplyService,
        InteractionReplyShapeService,
        CommandDeferralService,
        AutoDeferralService,
        ReplyProgressService,
        ErrorLogService,
        { provide: DISCORD_GATEWAY_CLIENT, useFactory: createGatewayClient },
        DiscordClientService,
        BotIdentityService,
        ChannelMessageService,
        ChannelSetupCheckService,
        UserDisplayNameService,
      ],
      exports: [
        DiscordClientService,
        BotIdentityService,
        ChannelMessageService,
        ChannelSetupCheckService,
        UserDisplayNameService,
        MemberRoleAccessService,
        CommandDeferralService,
        ReplyProgressService,
        DEBUG_COMMAND_ROLE_ID,
        ADMIN_COMMAND_ROLE_ID,
      ],
    };
  }

  static forRootAsync(options: DiscordClientModuleAsyncOptions): DynamicModule {
    return {
      module: DiscordClientModule,
      imports: [DiscordRestFactoryModule],
      providers: [
        {
          provide: DISCORD_BOT_TOKEN,
          useFactory: options.useFactory,
          inject: options.inject ?? [],
        },
        {
          provide: DEBUG_COMMAND_ROLE_ID,
          useFactory: options.useDebugRoleIdFactory ?? (() => undefined),
          inject: options.useDebugRoleIdFactory ? (options.inject ?? []) : [],
        },
        {
          provide: ADMIN_COMMAND_ROLE_ID,
          useFactory: options.useAdminRoleIdFactory ?? (() => undefined),
          inject: options.useAdminRoleIdFactory ? (options.inject ?? []) : [],
        },
        MemberRoleAccessService,
        HandledInteractionBuilderService,
        ShareButtonService,
        ChannelPostPermissionService,
        ShareReplyService,
        InteractionReplyShapeService,
        CommandDeferralService,
        AutoDeferralService,
        ReplyProgressService,
        ErrorLogService,
        { provide: DISCORD_GATEWAY_CLIENT, useFactory: createGatewayClient },
        DiscordClientService,
        BotIdentityService,
        ChannelMessageService,
        ChannelSetupCheckService,
        UserDisplayNameService,
      ],
      exports: [
        DiscordClientService,
        BotIdentityService,
        ChannelMessageService,
        ChannelSetupCheckService,
        UserDisplayNameService,
        MemberRoleAccessService,
        CommandDeferralService,
        ReplyProgressService,
        DEBUG_COMMAND_ROLE_ID,
        ADMIN_COMMAND_ROLE_ID,
      ],
    };
  }
}
