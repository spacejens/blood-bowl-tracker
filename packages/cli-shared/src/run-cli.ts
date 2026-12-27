import type { DynamicModule } from '@nestjs/common';
import type { INestApplicationContext, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/** Everything a CLI entrypoint supplies that is specific to that tool. */
export interface RunCliOptions<TSubcommand extends string, TArgs> {
  /**
   * Normally `process.argv`; the subcommand is read from index 2. `readArgs`
   * and `dispatch` read any further positional arguments straight off
   * `process.argv` themselves rather than through this array.
   */
  readonly argv: readonly string[];
  /** The tool's full subcommand list, used for validation and usage text. */
  readonly subcommands: readonly TSubcommand[];
  /**
   * The tool's Nest root module: a module class, or a DynamicModule such as
   * one built for the subcommand.
   */
  readonly module: Type<unknown> | DynamicModule;
  /**
   * Reads the subcommand's arguments. Called synchronously before the Nest
   * context is created, because reading stdin must finish first.
   */
  readonly readArgs: (subcommand: TSubcommand) => TArgs;
  /** Runs the subcommand against the tool's services. */
  readonly dispatch: (
    app: INestApplicationContext,
    subcommand: TSubcommand,
    args: TArgs,
  ) => Promise<unknown>;
  /**
   * Best-effort cleanup for the one case where `dispatch` resolved but a
   * later step in the same run — closing the Nest context, serialising the
   * result — then threw: the subcommand's side effects already landed, yet
   * the caller only ever sees an error. Called with the dispatch result, the
   * subcommand, and the parsed args, before that error is printed. Anything
   * it throws is swallowed, so it can never mask the original error or change
   * the exit code, and it is not called at all when dispatch never resolved.
   */
  readonly onCleanupFailureAfterDispatch?: (
    result: unknown,
    subcommand: TSubcommand,
    args: TArgs,
  ) => Promise<void>;
}

/** A dispatch that resolved, kept so a later failure can still clean up. */
interface DispatchedCall<TSubcommand extends string, TArgs> {
  readonly result: unknown;
  readonly subcommand: TSubcommand;
  readonly args: TArgs;
}

function readSubcommand<TSubcommand extends string>(
  argv: readonly string[],
  subcommands: readonly TSubcommand[],
): TSubcommand {
  const value = argv.at(2);
  if (subcommands.includes(value as TSubcommand)) {
    return value as TSubcommand;
  }
  throw new Error(
    `Usage: node dist/main.js <${subcommands.join('|')}>` +
      (value === undefined || value === '' ? '' : ` (got '${value}')`),
  );
}

async function runCleanupHook<TSubcommand extends string, TArgs>(
  options: RunCliOptions<TSubcommand, TArgs>,
  dispatched: DispatchedCall<TSubcommand, TArgs>,
): Promise<void> {
  try {
    await options.onCleanupFailureAfterDispatch?.(
      dispatched.result,
      dispatched.subcommand,
      dispatched.args,
    );
  } catch {
    // Best effort only: a failing cleanup must not replace the real error.
  }
}

/**
 * Drives a subcommand CLI: validates the subcommand, reads its arguments,
 * boots a Nest application context, dispatches, and prints the result as
 * JSON on stdout — or `{"error": message}` on stderr with exit code 1. When
 * dispatch already resolved and the failure came after it, that error also
 * carries `dispatchSucceeded: true`, so a caller can tell a run that did
 * nothing from one whose side effects already landed.
 *
 * A loose function rather than an `@Injectable()` service on purpose: it runs
 * before any Nest context exists and is what creates one, so DI cannot supply
 * it — CLAUDE.md's "Service vs. loose function", case 3 (bootstrap function).
 */
export async function runCli<TSubcommand extends string, TArgs>(
  options: RunCliOptions<TSubcommand, TArgs>,
): Promise<void> {
  let dispatched: DispatchedCall<TSubcommand, TArgs> | undefined;
  try {
    const subcommand = readSubcommand(options.argv, options.subcommands);
    // Must complete before the Nest context is created — see readArgs.
    const args = options.readArgs(subcommand);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class but documents a plain object
    const app = await NestFactory.createApplicationContext(options.module, {
      logger: false,
      // Without this Nest exits the process itself when a provider throws
      // during initialization, and with logging off that exit prints nothing.
      abortOnError: false,
    });
    let result: unknown;
    try {
      result = await options.dispatch(app, subcommand, args);
      dispatched = { result, subcommand, args };
    } finally {
      await app.close();
    }
    console.log(JSON.stringify(result, null, 2));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (dispatched === undefined) {
      console.error(JSON.stringify({ error: message }));
    } else {
      await runCleanupHook(options, dispatched);
      console.error(
        JSON.stringify({ error: message, dispatchSucceeded: true }),
      );
    }
    process.exit(1);
  }
}
