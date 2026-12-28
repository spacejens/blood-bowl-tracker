import type { InteractionKind } from '@blood-bowl-tracker/domain-enums';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type {
  ApplicationCommandOptionChoiceData,
  ApplicationCommandOptionData,
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  Interaction,
  InteractionReplyOptions,
  Message,
  MessageCreateOptions,
  RepliableInteraction,
  RESTPostAPIChannelMessageJSONBody,
  StringSelectMenuInteraction,
} from 'discord.js';
import {
  ApplicationIntegrationType,
  Client,
  InteractionContextType,
  Routes,
} from 'discord.js';

import { ALREADY_ANSWERED_REPLY } from './already-answered-reply';
import type { CommandDeferralOptions } from './command-deferral.service';
import { CommandDeferralService } from './command-deferral.service';
import { DiscordRestFactoryService } from './discord-rest-factory.service';
import { DISCORD_GATEWAY_CLIENT } from './gateway-client';
import type {
  HandledInteractionParameter,
  InteractionHandledListener,
} from './handled-interaction';
import type { HandledInteractionOptions } from './handled-interaction-builder.service';
import { HandledInteractionBuilderService } from './handled-interaction-builder.service';
import {
  type CommandReply,
  InteractionReplyShapeService,
} from './interaction-reply-shape.service';
import { MemberRoleAccessService } from './member-role-access.service';
import { ReplyProgressService } from './reply-progress.service';
import { SHARE_BUTTON_CUSTOM_ID } from './share-button.service';
import { ShareReplyService } from './share-reply.service';

export const DISCORD_BOT_TOKEN = Symbol('DISCORD_BOT_TOKEN');

/**
 * The Discord role id members must hold to run a command whose
 * `restrictedRole` is `'debug'` (the bot-development team's maintainer
 * tooling), or `undefined` where the deployment configured none, in which
 * case no restriction is applied. Supplied by the host application, so this
 * package stays free of any configuration concern, exactly like
 * `DISCORD_BOT_TOKEN`.
 */
export const DEBUG_COMMAND_ROLE_ID = Symbol('DEBUG_COMMAND_ROLE_ID');

/**
 * The same as `DEBUG_COMMAND_ROLE_ID`, for commands whose
 * `restrictedRole` is `'admin'` (league-administrator commands). Configured
 * independently, so the two audiences need not overlap.
 */
export const ADMIN_COMMAND_ROLE_ID = Symbol('ADMIN_COMMAND_ROLE_ID');

/** Which configured role a restricted command requires. */
export type RestrictedRole = 'debug' | 'admin';

const READY_TIMEOUT_MS = 30_000;

/** Reported as the `errorMessage` of a refused restricted-command attempt. */
const ACCESS_DENIED_ERROR_MESSAGE = 'Missing required role';

/**
 * `execute` should read only `interaction.options` and return its reply
 * rather than calling `interaction.reply()` itself — replying, logging and
 * notifying interaction-handled listeners all happen in the dispatcher,
 * after `execute` returns.
 * Every reply is sent ephemerally, visible only to the invoking user (see
 * `InteractionReplyShapeService.toReply`), so `execute` need not set
 * `MessageFlags.Ephemeral` itself. In a guild the reply also carries a "Share
 * publicly" button (see `InteractionReplyShapeService`).
 * `apps/discord-bot`'s `/debuginteractions` retrigger button relies on this:
 * it calls a registered `execute` directly with a minimal fabricated
 * interaction exposing only `options`, bypassing the dispatcher entirely. A
 * command that reads `.user`, `.member`, `.guild` or `.channel` would throw
 * when retriggered, so one that needs them sets `actsAsInvoker`, which rules
 * retriggering out. The one exception is handing the interaction to
 * `ReplyProgressService` (`update` or `replace`): on the retrigger's stand-in
 * that does nothing harmful.
 */
export interface SlashCommandDefinition extends CommandDeferralOptions {
  description: string;
  options?: ApplicationCommandOptionData[];
  /**
   * Opt in to one of the deployment's role restrictions: when the named
   * role kind has a role id configured, only a guild member holding it may
   * run this command, and anyone else — including anyone invoking it in a
   * DM, where there is no guild role to check — gets an ephemeral refusal
   * instead. A role kind with no configured id leaves the command open.
   * Deliberately an explicit per-command setting rather than a name-prefix
   * rule, so the naming convention and the access rule stay independent.
   */
  restrictedRole?: RestrictedRole;
  /**
   * Whether `execute` acts in the name of the user who ran the command, or
   * on what that user may do. Such a command may read `.user` and `.member`,
   * and `/debuginteractions` refuses to run it again.
   */
  actsAsInvoker?: boolean;
  // `deferEphemeral`, `deferredMessage` and `retriggerDeferredMessage` come
  // from `CommandDeferralOptions`.
  /**
   * For a `deferEphemeral` command whose `execute` can outlast the 15
   * minutes Discord honours an interaction's token for: when the final edit
   * of the deferred reply fails because the token has expired, the reply is
   * posted as a normal message in the interaction's channel instead,
   * mentioning the invoking user so they are notified. That message is
   * public, visible to everyone in the channel, unlike the ephemeral reply
   * it replaces. Applies to the generic failure reply too. The mention is
   * prefixed to the reply's text, so a plain-text reply close to Discord's
   * 2000-character limit may no longer fit; that post then fails and the
   * reply is lost, with only the failure logged. A reply carrying a
   * `channelReply` (see `CommandReplyOptions`) is posted as that version
   * instead, so detail meant only for the invoking user stays private.
   * Progress shown through `ReplyProgressService` moves to one channel
   * message the same way once the token expires. The reply then deletes
   * that progress message and is posted as a new channel message mentioning
   * the user, so they are notified.
   */
  postToChannelWhenReplyExpires?: boolean;
  execute: (interaction: ChatInputCommandInteraction) => Promise<CommandReply>;
  autocomplete?: (
    interaction: AutocompleteInteraction,
  ) => Promise<ApplicationCommandOptionChoiceData[]>;
}

/**
 * Should read only `interaction.customId`, for the same reason described on
 * `SlashCommandDefinition`: the `/debuginteractions` retrigger button calls a
 * registered handler directly with a fabricated interaction exposing only
 * `customId`. Its reply is sent ephemerally as a new message, visible only
 * to whoever clicked, and the message the button is on is left unchanged.
 * The one built-in exception is the share button (`ShareReplyService`), which
 * updates the components of the message it is on to take itself off and
 * returns `ALREADY_ANSWERED_REPLY` so nothing more is sent.
 */
export type ButtonHandler = (
  interaction: ButtonInteraction,
) => Promise<string | InteractionReplyOptions>;

/**
 * Should read only `interaction.customId` and `interaction.values`, for the
 * same reason described on `SlashCommandDefinition`. Its reply is sent
 * ephemerally as a new message, like a button handler's.
 */
export type SelectMenuHandler = (
  interaction: StringSelectMenuInteraction,
) => Promise<string | InteractionReplyOptions>;

/**
 * Receives every message created in a channel the bot can see. Handlers are
 * dispatched in registration order and are independent: one that rejects is
 * logged and does not stop the others. Unlike the interaction handlers there
 * is no prefix routing — a message carries nothing to route on, so each
 * handler filters for the messages it cares about itself (by channel id, by
 * `webhookId`, and so on).
 */
export type MessageHandler = (message: Message) => Promise<void>;

interface ReplyWithHandlerOptions {
  interaction: ButtonInteraction | StringSelectMenuInteraction;
  handle: () => Promise<string | InteractionReplyOptions>;
  /** Human-readable description of the component, for the log line. */
  description: string;
  kind: Extract<InteractionKind, 'button' | 'select_menu'>;
  /** The matched customId prefix, which is the catalog entry's name. */
  name: string;
  parameters: HandledInteractionParameter[];
}

@Injectable()
export class DiscordClientService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DiscordClientService.name);
  private readonly commandHandlers = new Map<string, SlashCommandDefinition>();
  private readonly autocompleteHandlers = new Map<
    string,
    NonNullable<SlashCommandDefinition['autocomplete']>
  >();
  private readonly buttonHandlers = new Map<string, ButtonHandler>();
  private readonly selectMenuHandlers = new Map<string, SelectMenuHandler>();
  private readonly messageHandlers: MessageHandler[] = [];
  private readonly interactionHandledListeners: InteractionHandledListener[] =
    [];

  constructor(
    @Inject(DISCORD_BOT_TOKEN) private readonly token: string,
    @Inject(DISCORD_GATEWAY_CLIENT) private readonly client: Client,
    @Optional()
    @Inject(DEBUG_COMMAND_ROLE_ID)
    private readonly debugRoleId: string | undefined,
    @Optional()
    @Inject(ADMIN_COMMAND_ROLE_ID)
    private readonly adminRoleId: string | undefined,
    private readonly memberRoleAccess: MemberRoleAccessService,
    private readonly handledInteractionBuilder: HandledInteractionBuilderService,
    private readonly replyShape: InteractionReplyShapeService,
    private readonly commandDeferral: CommandDeferralService,
    private readonly replyProgress: ReplyProgressService,
    private readonly shareReply: ShareReplyService,
    private readonly errorLog: ErrorLogService,
    private readonly restFactory: DiscordRestFactoryService,
  ) {
    // The share button every private reply carries. Registered before any
    // host handler so its reserved customId always wins first-match routing.
    this.buttonHandlers.set(SHARE_BUTTON_CUSTOM_ID, (interaction) =>
      this.shareReply.share(interaction),
    );
  }

  /**
   * Only wires up event listeners. Logging in is deliberately NOT done here:
   * two machines run this app at once and only the one that wins leader
   * election may open a gateway session, since Discord delivers every gateway
   * event to every connected session of an unsharded bot. The elected machine
   * calls `connect()` explicitly.
   */
  onModuleInit(): void {
    this.client.on('error', (error) => {
      this.errorLog.logError(this.logger, 'Discord client error', error);
    });
    this.client.on('interactionCreate', (interaction) => {
      this.handleInteraction(interaction).catch((error: unknown) => {
        this.errorLog.logError(
          this.logger,
          `Unhandled error in ${this.describeInteraction(interaction)}`,
          error,
        );
      });
    });
    this.client.on('messageCreate', (message) => {
      this.handleMessage(message).catch((error: unknown) => {
        this.errorLog.logError(
          this.logger,
          `Unexpected error dispatching message handlers for message ${message.id} in channel ${message.channelId}`,
          error,
        );
      });
    });
  }

  /**
   * Opens the gateway session and resolves once the client is ready. Called by
   * the leader-election service after this instance wins the advisory lock, and
   * again after a later win if the attempt failed; never after one has
   * succeeded. Rejecting here is recoverable — the caller releases the
   * lock and re-enters the election rather than crashing the process — but
   * only if the login is actually abandoned first: a bare timeout would leave
   * `login()` in flight, and a login that later succeeds after this machine
   * has already released the lock (and a standby has become active) opens the
   * exact duplicate gateway session leader election exists to prevent. Both
   * the timeout and the `ready` listener are torn down here so neither can
   * fire after this method has settled.
   */
  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const onReady = () => {
        clearTimeout(timeout);
        this.logger.log(`Logged in as ${this.client.user?.tag ?? 'unknown'}`);
        resolve();
      };
      const timeout = setTimeout(() => {
        this.client.off('ready', onReady);
        void this.client.destroy();
        reject(
          new Error(
            `Discord client did not become ready within ${READY_TIMEOUT_MS}ms`,
          ),
        );
      }, READY_TIMEOUT_MS);
      this.client.once('ready', onReady);
      this.client.login(this.token).catch((error: unknown) => {
        clearTimeout(timeout);
        this.client.off('ready', onReady);
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.destroy();
  }

  async sendMessage(
    channelId: string,
    content: string | InteractionReplyOptions,
  ): Promise<void> {
    const channel = await this.client.channels.fetch(channelId);
    if (!channel) {
      throw new Error(`Discord channel not found: ${channelId}`);
    }
    if (!channel.isSendable()) {
      throw new Error(`Discord channel is not sendable: ${channelId}`);
    }
    await channel.send(content as string | MessageCreateOptions);
  }

  /**
   * Sends a message through Discord's plain REST API, deliberately never
   * through `this.client`. A standby machine must never open a gateway
   * session — it would receive, and race to answer, the same interactions as
   * the elected machine, which is exactly what leader election prevents — but
   * it can still post over REST.
   *
   * The `REST` client is built per call, by `DiscordRestFactoryService`: it
   * is a cheap, stateless object with no connection to open, and this path
   * runs once at standby startup, so caching it as an instance field would
   * buy nothing. If a future caller
   * ever sends repeatedly, promote it to a cached instance field instead —
   * a fresh client per call also means a fresh rate-limit bucket per call,
   * which would lose the shared rate-limit tracking this method exists to
   * gain.
   *
   * Errors propagate to the caller, matching `sendMessage`.
   */
  async sendMessageOverRest(
    channelId: string,
    content: RESTPostAPIChannelMessageJSONBody,
  ): Promise<void> {
    const rest = this.restFactory.create(this.token);
    await rest.post(Routes.channelMessages(channelId), { body: content });
  }

  /**
   * Registers slash commands globally, so they work both in every server the
   * bot belongs to and in DMs with the bot. `contexts` is what makes a command
   * usable in a DM; `integrationTypes` keeps the guild-install model, so a
   * user still has to share a server with the bot to DM it.
   *
   * `application.commands.set` REPLACES the application's entire command list,
   * so all slash commands across the application must be registered via a
   * single call to this method. If another service calls `registerCommands`
   * separately, it will wipe out the commands registered by a previous call.
   *
   * Going global costs propagation speed: Discord can take up to ~1 hour to
   * show a changed command definition (name, description, options), whereas
   * guild-scoped updates are near-instant. Handler behaviour is unaffected
   * and changes as soon as the bot redeploys.
   */
  async registerCommands(commands: SlashCommandDefinition[]): Promise<void> {
    for (const command of commands) {
      this.commandHandlers.set(command.name, command);
      if (command.postToChannelWhenReplyExpires) {
        this.replyProgress.allowChannelFallback(command.name);
      }
      if (command.autocomplete) {
        this.autocompleteHandlers.set(command.name, command.autocomplete);
      }
    }
    const commandData = commands.map((command) => ({
      name: command.name,
      description: command.description,
      ...(command.options ? { options: command.options } : {}),
      contexts: [InteractionContextType.Guild, InteractionContextType.BotDM],
      integrationTypes: [ApplicationIntegrationType.GuildInstall],
    }));
    // `application` is only null before the client is ready, and this method
    // is always called after `connect()` awaited the `ready` event.
    const { application } = this.client;
    if (application === null) {
      throw new Error(
        'Slash commands can only be registered once the Discord client is ready',
      );
    }
    await application.commands.set(commandData);
  }

  /**
   * Registers a handler for button interactions whose `customId` starts with
   * `prefix`. Prefixes are matched with `startsWith`, first match wins, so
   * distinct features must use non-overlapping prefixes (e.g. `deepdive:era:`).
   */
  registerButtonHandler(prefix: string, handler: ButtonHandler): void {
    this.buttonHandlers.set(prefix, handler);
  }

  /**
   * Registers a handler for string-select-menu interactions whose `customId`
   * starts with `prefix`. Matched exactly like `registerButtonHandler`, and
   * deliberately using the same prefixes: a menu's customId is
   * `<prefix>menu:<index>`, so one feature's buttons and menus route to the
   * same place without a second prefix scheme.
   */
  registerSelectMenuHandler(prefix: string, handler: SelectMenuHandler): void {
    this.selectMenuHandlers.set(prefix, handler);
  }

  /**
   * Registers a handler invoked for every message the bot can see. Deliberately
   * unfiltered: filtering is the handler's own job, because different features
   * care about different channels and message sources.
   */
  registerMessageHandler(handler: MessageHandler): void {
    this.messageHandlers.push(handler);
  }

  /**
   * Registers a listener told about every handled slash command, button
   * click and select-menu selection, once the user has been replied to.
   * Listeners are called in registration order and are independent: one
   * that fails is logged as a warning and affects neither the reply nor the
   * other listeners. This is how a host application records usage without
   * this package knowing where or how it is stored.
   */
  registerInteractionHandledListener(
    listener: InteractionHandledListener,
  ): void {
    this.interactionHandledListeners.push(listener);
  }

  /**
   * The button handler a given `customId` would route to, matched by the same
   * first-registered-prefix-wins rule the live dispatcher uses. Exposed so a
   * caller can invoke a component's handler without a real Discord event —
   * which is how `/debuginteractions` retriggers a recorded past button.
   */
  findButtonHandler(customId: string): ButtonHandler | undefined {
    return this.matchHandler(this.buttonHandlers, customId)?.handler;
  }

  /** The select-menu equivalent of `findButtonHandler`. */
  findSelectMenuHandler(customId: string): SelectMenuHandler | undefined {
    return this.matchHandler(this.selectMenuHandlers, customId)?.handler;
  }

  private async handleInteraction(interaction: Interaction): Promise<void> {
    if (interaction.isAutocomplete()) {
      const autocomplete = this.autocompleteHandlers.get(
        interaction.commandName,
      );
      if (!autocomplete) {
        return;
      }
      const choices = await autocomplete(interaction);
      await interaction.respond(choices);
      return;
    }
    if (interaction.isButton()) {
      const match = this.matchHandler(
        this.buttonHandlers,
        interaction.customId,
      );
      if (match) {
        await this.replyWithHandler({
          interaction,
          handle: () => match.handler(interaction),
          description: `button ${interaction.customId}`,
          kind: 'button',
          name: match.prefix,
          parameters: this.handledInteractionBuilder.componentIdParameters(
            interaction.customId,
            match.prefix,
          ),
        });
      }
      return;
    }
    if (interaction.isStringSelectMenu()) {
      const match = this.matchHandler(
        this.selectMenuHandlers,
        interaction.customId,
      );
      if (match) {
        await this.replyWithHandler({
          interaction,
          handle: () => match.handler(interaction),
          description: `select menu ${interaction.customId} (${interaction.values.join(', ')})`,
          kind: 'select_menu',
          name: match.prefix,
          parameters: [
            ...this.handledInteractionBuilder.componentIdParameters(
              interaction.customId,
              match.prefix,
            ),
            ...interaction.values.map((value) => ({ key: 'value', value })),
          ],
        });
      }
      return;
    }
    if (!interaction.isChatInputCommand()) {
      return;
    }
    const definition = this.commandHandlers.get(interaction.commandName);
    if (!definition) {
      return;
    }
    if (this.isDenied(definition, interaction)) {
      await interaction.reply(this.replyShape.accessDenied(interaction));
      this.notifyInteractionHandled({
        interaction,
        kind: 'command',
        name: interaction.commandName,
        parameters:
          this.handledInteractionBuilder.commandParameters(interaction),
        outcome: 'failure',
        errorMessage: ACCESS_DENIED_ERROR_MESSAGE,
      });
      return;
    }
    try {
      await this.commandDeferral.defer(interaction, definition);
      const content = await definition.execute(interaction);
      this.logger.log(
        `Handled /${interaction.commandName} from ${interaction.user.tag} (${interaction.user.id}) in ${this.describeChannel(interaction)} (${interaction.channelId})`,
      );
      await this.sendReply(interaction, content, definition);
      await this.shareReply.offerPrompt(interaction, content);
      this.notifyInteractionHandled({
        interaction,
        kind: 'command',
        name: interaction.commandName,
        parameters:
          this.handledInteractionBuilder.commandParameters(interaction),
        outcome: 'success',
      });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to handle /${interaction.commandName} command`,
        error,
      );
      await this.sendReply(interaction, 'I am badly hurt', definition).catch(
        (replyError: unknown) => {
          this.errorLog.logError(
            this.logger,
            `Failed to send failure reply for /${interaction.commandName}`,
            replyError,
          );
        },
      );
      this.notifyInteractionHandled({
        interaction,
        kind: 'command',
        name: interaction.commandName,
        parameters:
          this.handledInteractionBuilder.commandParameters(interaction),
        outcome: 'failure',
        errorMessage: this.errorMessage(error),
      });
    }
  }

  /**
   * Runs every registered handler for one message. A handler that rejects is
   * logged and skipped rather than aborting the rest: the handlers are
   * unrelated features that happen to share the event, so one failing must not
   * silence the others.
   */
  private async handleMessage(message: Message): Promise<void> {
    for (const handler of this.messageHandlers) {
      try {
        await handler(message);
      } catch (error) {
        this.errorLog.logError(
          this.logger,
          `Unhandled message handler error for message ${message.id} in channel ${message.channelId}`,
          error,
        );
      }
    }
  }

  /**
   * Tells every interaction-handled listener about one handled interaction.
   * Callers invoke it only after the user has been replied to, and it does
   * not wait for the listeners.
   */
  private notifyInteractionHandled(options: HandledInteractionOptions): void {
    for (const listener of this.interactionHandledListeners) {
      void this.invokeListener(listener, options);
    }
  }

  /**
   * Runs one listener, best-effort. Deliberately swallows its failure,
   * whether a rejection or a synchronous throw: the user has already been
   * replied to, and a listener must never turn a working command into a
   * broken one or stop the other listeners. Each listener gets its own
   * top-level event object; listeners are expected to treat the event as
   * read-only.
   */
  private async invokeListener(
    listener: InteractionHandledListener,
    options: HandledInteractionOptions,
  ): Promise<void> {
    try {
      await listener(this.handledInteractionBuilder.build(options));
    } catch (error) {
      this.errorLog.logWarn(
        this.logger,
        'Interaction-handled listener failed',
        error,
      );
    }
  }

  /**
   * The role id a member must hold to run `definition`: the configured id
   * for its `restrictedRole`, or `undefined` when it opts into no
   * restriction or its role kind has no configured id — in which case it is
   * open to everyone. Public so a caller that runs a command's `execute`
   * outside this dispatcher (the `/debuginteractions` retrigger button)
   * applies exactly the same rule.
   */
  requiredRoleId(definition: SlashCommandDefinition): string | undefined {
    // Annotated so the switch below is exhaustive over `undefined` too, which
    // lets the compiler see that every path returns.
    const role: RestrictedRole | undefined = definition.restrictedRole;
    switch (role) {
      case 'debug':
        return this.debugRoleId;
      case 'admin':
        return this.adminRoleId;
      case undefined:
        return undefined;
    }
  }

  /**
   * Whether this invocation must be refused: the command opted into a
   * restricted role, this deployment configured an id for it, and the
   * invoking member does not hold it. An unrestricted command, or a
   * deployment with no configured role, is never refused and behaves
   * exactly like an open command.
   *
   * A refusal is still reported to interaction-handled listeners as a failed
   * command, so it needs no separate telemetry and reaches them like any
   * other outcome.
   */
  private isDenied(
    definition: SlashCommandDefinition,
    interaction: ChatInputCommandInteraction,
  ): boolean {
    const roleId = this.requiredRoleId(definition);
    if (roleId === undefined) {
      return false;
    }
    return !this.memberRoleAccess.hasRole(interaction.member, roleId);
  }

  /**
   * Sends a reply chosen by the interaction's actual acknowledgment state: a
   * plain reply if never deferred or replied to, otherwise an edit of the
   * existing acknowledgment. A plain reply is always ephemeral (see
   * `InteractionReplyShapeService.toReply`); an edit keeps the visibility
   * fixed when the reply was deferred. Checked on the interaction itself
   * rather than a static per-command setting, since a `deferReply()` call can
   * fail before it takes effect — in which case `reply` is still correct.
   * Shared by the
   * command dispatcher and `replyWithHandler`: a button/select-menu handler
   * may itself defer the real interaction before returning (see
   * `DebugRetriggerHandlerService`), so this same check applies there too.
   *
   * `definition` is given only for a slash command; when it opts into
   * `postToChannelWhenReplyExpires` and the edit fails because the
   * interaction's token expired, the reply goes to the channel instead.
   */
  private async sendReply(
    interaction: RepliableInteraction,
    content: CommandReply,
    definition?: SlashCommandDefinition,
  ): Promise<void> {
    if (!interaction.deferred && !interaction.replied) {
      await interaction.reply(this.replyShape.toReply(content, interaction));
      return;
    }
    try {
      await interaction.editReply(
        this.replyShape.toEditReply(content, interaction),
      );
    } catch (error) {
      if (
        !definition?.postToChannelWhenReplyExpires ||
        !this.replyShape.isReplyExpired(error)
      ) {
        throw error;
      }
      await this.replyProgress.postToChannel(
        interaction,
        content,
        definition.name,
      );
    }
  }

  /** The message of a caught error, for `HandledInteraction.errorMessage`. */
  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  /** First registered prefix that `customId` starts with, with its handler. */
  private matchHandler<T>(
    handlers: Map<string, T>,
    customId: string,
  ): { prefix: string; handler: T } | undefined {
    const entry = handlers
      .entries()
      .find(([prefix]) => customId.startsWith(prefix));
    return entry ? { prefix: entry[0], handler: entry[1] } : undefined;
  }

  /**
   * Runs a component handler and replies with its output, logging the handled
   * component or falling back to the hurt message when the handler throws, and
   * notifying interaction-handled listeners either way. Shared by the button
   * and select-menu branches.
   */
  private async replyWithHandler(
    options: ReplyWithHandlerOptions,
  ): Promise<void> {
    const { interaction, kind, name, parameters } = options;
    try {
      const content = await options.handle();
      this.logger.log(
        `Handled ${options.description} from ${interaction.user.tag} (${interaction.user.id}) in ${this.describeChannel(interaction)} (${interaction.channelId})`,
      );
      if (content !== ALREADY_ANSWERED_REPLY) {
        await this.sendReply(interaction, content);
        await this.shareReply.offerPrompt(interaction, content);
      }
      this.notifyInteractionHandled({
        interaction,
        kind,
        name,
        parameters,
        outcome: 'success',
      });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to handle ${options.description}`,
        error,
      );
      await this.sendReply(interaction, 'I am badly hurt').catch(
        (replyError: unknown) => {
          this.errorLog.logError(
            this.logger,
            `Failed to send failure reply for ${options.description}`,
            replyError,
          );
        },
      );
      this.notifyInteractionHandled({
        interaction,
        kind,
        name,
        parameters,
        outcome: 'failure',
        errorMessage: this.errorMessage(error),
      });
    }
  }

  /** Any interaction by its id, its command or component, and its channel. */
  private describeInteraction(interaction: Interaction): string {
    const source =
      'commandName' in interaction
        ? `/${interaction.commandName}`
        : interaction.customId;
    return `interaction ${interaction.id} (${source}) in channel ${interaction.channelId ?? 'unknown'}`;
  }

  private describeChannel(interaction: Interaction): string {
    if (interaction.channel && 'name' in interaction.channel) {
      return interaction.channel.name ?? 'unknown channel';
    }
    return 'unknown channel';
  }
}
