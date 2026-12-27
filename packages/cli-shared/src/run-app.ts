import type {
  DynamicModule,
  INestApplicationContext,
  LogLevel,
  Type,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/**
 * A provider that may claim a failed run as an early abort with an exit code
 * of its own, so the person gets a message that fits instead of a stack
 * trace.
 */
export interface RunAbortHandler {
  /**
   * Called with what the run threw. Prints what the person needs and returns
   * the exit code to end with, or `undefined` to leave the error to the
   * failure label and exit 1.
   */
  onAbort(error: unknown): number | undefined;
}

/** Everything a single-run CLI entrypoint supplies that is specific to it. */
export interface RunAppOptions<TOutcome> {
  /** The tool's Nest root module, usually `AppModule.register()`. */
  readonly module: Type<unknown> | DynamicModule;
  /** The tool's work, run against the booted context. */
  readonly run: (app: INestApplicationContext) => Promise<TOutcome>;
  /**
   * Prints the outcome, called after the context is closed. Returns the exit
   * code to end with; `undefined` or 0 means success.
   */
  readonly onOutcome: (outcome: TOutcome) => number | undefined;
  /** Printed before the error when anything fails, e.g. `'Review failed:'`. */
  readonly failureLabel: string;
  /**
   * Exit explicitly with 0 on success. Needed by a tool whose open database
   * socket would otherwise keep the event loop, and so the process, alive.
   */
  readonly exitOnSuccess?: boolean;
  /**
   * The provider asked first when anything fails. Resolved from the context
   * as soon as it exists, because the context is already closed by the time
   * a failure reaches `runApp`.
   */
  readonly abortHandler?: Type<RunAbortHandler>;
  /**
   * The Nest log levels to print, for a tool whose services log something the
   * person running it needs to see. Off when omitted.
   */
  readonly logger?: LogLevel[];
}

/** What runInContext resolved from the context for use after it closes. */
interface ResolvedProviders {
  abortHandler?: RunAbortHandler;
}

async function runInContext<TOutcome>(
  options: RunAppOptions<TOutcome>,
  resolved: ResolvedProviders,
): Promise<TOutcome> {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class but documents a plain object
  const app = await NestFactory.createApplicationContext(options.module, {
    logger: options.logger ?? false,
    // Without this Nest exits the process itself when a provider throws during
    // initialization, and with logging off that exit prints nothing.
    abortOnError: false,
  });
  try {
    if (options.abortHandler !== undefined) {
      resolved.abortHandler = app.get(options.abortHandler);
    }
    return await options.run(app);
  } finally {
    await app.close();
  }
}

/**
 * The handler's exit code for the error. A handler that itself throws must not
 * replace the run's real failure, so that case falls back to the plain failure
 * path, which reports the original error.
 */
function askAbortHandler(
  handler: RunAbortHandler | undefined,
  error: unknown,
): number | undefined {
  try {
    return handler?.onAbort(error);
  } catch {
    return undefined;
  }
}

/**
 * Drives a CLI that takes no subcommand: boots a Nest application context
 * with logging off unless `logger` names levels to print, runs the tool's
 * work, closes the context even when that work throws, then hands the outcome
 * to `onOutcome`. A non-zero code from `onOutcome` ends the process with that
 * code. On any failure the `abortHandler`, when given, is asked first and its
 * exit code wins; otherwise `failureLabel` is printed with the error and the
 * process exits with status 1.
 *
 * A loose function rather than an `@Injectable()` service on purpose: it runs
 * before any Nest context exists and is what creates one, so DI cannot supply
 * it — CLAUDE.md's "Service vs. loose function", case 3 (bootstrap function).
 */
export async function runApp<TOutcome>(
  options: RunAppOptions<TOutcome>,
): Promise<void> {
  const resolved: ResolvedProviders = {};
  let exitCode: number;
  try {
    exitCode = options.onOutcome(await runInContext(options, resolved)) ?? 0;
  } catch (error: unknown) {
    const abortCode = askAbortHandler(resolved.abortHandler, error);
    if (abortCode === undefined) {
      console.error(options.failureLabel, error);
    }
    process.exit(abortCode ?? 1);
    return;
  }
  if (exitCode !== 0 || options.exitOnSuccess === true) {
    process.exit(exitCode);
  }
}
