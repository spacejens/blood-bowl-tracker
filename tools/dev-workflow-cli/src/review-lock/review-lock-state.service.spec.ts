import type * as NodeFs from 'node:fs';
import type { Stats } from 'node:fs';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ReviewLockState } from './review-lock-state.service';
import {
  EMPTY_REVIEW_LOCK_STATE,
  ReviewLockStateService,
} from './review-lock-state.service';

type StatSync = typeof NodeFs.statSync;
type OpenSync = typeof NodeFs.openSync;

// Only `statSync` needs to be swappable, to simulate the mutex file
// vanishing between the failed create and the stat in the tests below. It
// delegates to the current test's mock, installed fresh in beforeEach and
// defaulting to the real implementation. Every other export is the real
// `node:fs`, so the rest of this suite's real-filesystem tests are unaffected.
const fs = vi.hoisted(() => {
  const state: { current: Mock<StatSync> | undefined } = {
    current: undefined,
  };
  const open: { current: Mock<OpenSync> | undefined } = {
    current: undefined,
  };
  return {
    state,
    open,
    getOpen: (): Mock<OpenSync> => {
      if (!open.current) {
        throw new Error('openSync mock was not installed for this test');
      }
      return open.current;
    },
    get: (): Mock<StatSync> => {
      if (!state.current) {
        throw new Error('statSync mock was not installed for this test');
      }
      return state.current;
    },
  };
});

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>();
  return {
    ...actual,
    statSync: ((...args: Parameters<StatSync>) =>
      fs.get()(...args)) as StatSync,
    openSync: ((...args: Parameters<OpenSync>) =>
      fs.getOpen()(...args)) as OpenSync,
  };
});

describe('ReviewLockStateService', () => {
  let service: ReviewLockStateService;
  let gitRoots: MockProxy<GitRootsService>;
  let statSync: Mock<StatSync>;
  let openSyncMock: Mock<OpenSync>;
  let realStatSync: StatSync;
  let actualOpenSync: OpenSync;
  let fixture: string;
  let mainRoot: string;
  let statePath: string;
  let mutexPath: string;

  const HOLDER_STATE: ReviewLockState = {
    holder: {
      id: 'branch-a',
      acquiredAt: '2026-09-06T03:00:00.000Z',
      heartbeatAt: '2026-09-06T03:04:30.000Z',
    },
    queue: [{ id: 'branch-b', enqueuedAt: '2026-09-06T03:01:00.000Z' }],
  };

  const writeState = (content: string): void => {
    mkdirSync(join(mainRoot, '.claude/review-lock'), { recursive: true });
    writeFileSync(statePath, content, 'utf8');
  };

  const readState = (): unknown =>
    JSON.parse(readFileSync(statePath, 'utf8')) as unknown;

  beforeEach(async () => {
    const actual = await vi.importActual<typeof NodeFs>('node:fs');
    realStatSync = actual.statSync;
    statSync = vi.fn(actual.statSync);
    fs.state.current = statSync;
    actualOpenSync = actual.openSync;
    openSyncMock = vi.fn(actual.openSync);
    fs.open.current = openSyncMock;

    fixture = mkdtempSync(join(tmpdir(), 'review-lock-'));
    mainRoot = join(fixture, 'main');
    mkdirSync(mainRoot, { recursive: true });
    statePath = join(mainRoot, '.claude/review-lock/state.json');
    mutexPath = `${statePath}.lock`;

    gitRoots = mock<GitRootsService>();
    gitRoots.resolve.mockResolvedValue({
      mainRoot,
      worktreeRoot: join(fixture, 'worktree'),
      isWorktree: true,
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReviewLockStateService,
        { provide: GitRootsService, useValue: gitRoots },
      ],
    }).compile();
    service = moduleRef.get(ReviewLockStateService);
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.state.current = undefined;
    fs.open.current = undefined;
    rmSync(fixture, { recursive: true, force: true });
  });

  it('reads the empty state when no state file exists yet', async () => {
    await expect(service.read()).resolves.toEqual(EMPTY_REVIEW_LOCK_STATE);
  });

  it('reads a previously written state', async () => {
    writeState(JSON.stringify(HOLDER_STATE));

    await expect(service.read()).resolves.toEqual(HOLDER_STATE);
  });

  it('treats unparseable JSON as the empty state', async () => {
    writeState('{ this is not json');

    await expect(service.read()).resolves.toEqual(EMPTY_REVIEW_LOCK_STATE);
  });

  it('treats a JSON null as the empty state', async () => {
    writeState('null');

    await expect(service.read()).resolves.toEqual(EMPTY_REVIEW_LOCK_STATE);
  });

  it('drops a holder with an empty id', async () => {
    writeState(
      JSON.stringify({
        holder: {
          id: '',
          acquiredAt: '2026-09-06T03:00:00.000Z',
          heartbeatAt: '2026-09-06T03:04:30.000Z',
        },
        queue: [],
      }),
    );

    await expect(service.read()).resolves.toEqual(EMPTY_REVIEW_LOCK_STATE);
  });

  it('reads a queue that is not an array as empty', async () => {
    writeState(JSON.stringify({ holder: null, queue: { id: 'branch-b' } }));

    await expect(service.read()).resolves.toEqual(EMPTY_REVIEW_LOCK_STATE);
  });

  it('skips null and empty-id queue entries while keeping the rest', async () => {
    writeState(
      JSON.stringify({
        holder: null,
        queue: [
          null,
          { id: '', enqueuedAt: '2026-09-06T03:00:00.000Z' },
          { id: 'branch-b', enqueuedAt: '2026-09-06T03:01:00.000Z' },
        ],
      }),
    );

    await expect(service.read()).resolves.toEqual({
      holder: undefined,
      queue: [{ id: 'branch-b', enqueuedAt: '2026-09-06T03:01:00.000Z' }],
    });
  });

  it('drops a malformed holder while keeping well-formed queue entries', async () => {
    writeState(
      JSON.stringify({
        holder: { id: 'branch-a' },
        queue: [
          { id: 'branch-b', enqueuedAt: '2026-09-06T03:01:00.000Z' },
          { id: 42 },
        ],
      }),
    );

    await expect(service.read()).resolves.toEqual({
      holder: undefined,
      queue: [{ id: 'branch-b', enqueuedAt: '2026-09-06T03:01:00.000Z' }],
    });
  });

  it('keeps only the known fields of the holder and of each queue entry', async () => {
    writeState(
      JSON.stringify({
        holder: { ...HOLDER_STATE.holder, extra: true },
        queue: [{ ...HOLDER_STATE.queue[0], extra: 1 }],
        extra: 'ignored',
      }),
    );

    await expect(service.read()).resolves.toEqual(HOLDER_STATE);
  });

  it('keeps a valid holder when the queue key is missing', async () => {
    writeState(JSON.stringify({ holder: HOLDER_STATE.holder }));

    await expect(service.read()).resolves.toEqual({
      holder: HOLDER_STATE.holder,
      queue: [],
    });
  });

  it('keeps a valid queue when the holder key is missing', async () => {
    writeState(JSON.stringify({ queue: HOLDER_STATE.queue }));

    await expect(service.read()).resolves.toEqual({
      holder: undefined,
      queue: HOLDER_STATE.queue,
    });
  });

  it('treats a primitive JSON root as the empty state', async () => {
    writeState('42');

    await expect(service.read()).resolves.toEqual(EMPTY_REVIEW_LOCK_STATE);
  });

  it('treats a top-level JSON array as the empty state', async () => {
    writeState(JSON.stringify([HOLDER_STATE]));

    await expect(service.read()).resolves.toEqual(EMPTY_REVIEW_LOCK_STATE);
  });

  it('creates the directory lazily and writes the mutated state', async () => {
    const result = await service.mutate(() => ({
      state: HOLDER_STATE,
      result: 'done',
    }));

    expect(result).toBe('done');
    expect(readState()).toEqual(HOLDER_STATE);
  });

  it('passes the current state into the mutation and leaves no temp file behind', async () => {
    writeState(JSON.stringify(HOLDER_STATE));

    const seen = await service.mutate((state) => ({
      state: { holder: undefined, queue: state.queue },
      result: state.holder?.id,
    }));

    expect(seen).toBe('branch-a');
    expect(readState()).toEqual({ holder: null, queue: HOLDER_STATE.queue });
    expect(readdirSync(join(mainRoot, '.claude/review-lock')).sort()).toEqual([
      'state.json',
    ]);
  });

  it('removes the mutex file after a successful mutation', async () => {
    await service.mutate(() => ({ state: HOLDER_STATE, result: null }));

    expect(existsSync(mutexPath)).toBe(false);
  });

  it('removes the mutex file when the mutation throws', async () => {
    await expect(
      service.mutate(() => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(existsSync(mutexPath)).toBe(false);
  });

  it('force-clears a stale mutex file and proceeds immediately', async () => {
    mkdirSync(join(mainRoot, '.claude/review-lock'), { recursive: true });
    writeFileSync(mutexPath, '', 'utf8');
    const longAgo = new Date('2020-01-01T00:00:00.000Z');
    utimesSync(mutexPath, longAgo, longAgo);

    await service.mutate(() => ({ state: HOLDER_STATE, result: null }));

    expect(readState()).toEqual(HOLDER_STATE);
    expect(existsSync(mutexPath)).toBe(false);
  });

  it('waits, then force-clears a fresh mutex that never goes away', async () => {
    vi.useFakeTimers();
    mkdirSync(join(mainRoot, '.claude/review-lock'), { recursive: true });
    closeSync(openSync(mutexPath, 'wx'));

    const pending = service.mutate(() => ({
      state: HOLDER_STATE,
      result: null,
    }));
    // Still waiting just short of the 5s maximum wait: a fresh mutex is not
    // cleared on sight.
    await vi.advanceTimersByTimeAsync(4950);
    expect(existsSync(statePath)).toBe(false);

    // Exactly at the maximum wait the mutex is force-cleared.
    await vi.advanceTimersByTimeAsync(50);
    expect(readState()).toEqual(HOLDER_STATE);
    await pending;
  });

  describe('mutex staleness boundary', () => {
    const NOW_MS = Date.parse('2026-09-06T03:10:00.000Z');

    /** Reports the mutex as `ageMs` old at the faked current time. */
    function stubMutexAge(ageMs: number): void {
      statSync.mockImplementation((...args: Parameters<StatSync>) =>
        args[0] === mutexPath
          ? mock<Stats>({ mtimeMs: NOW_MS - ageMs })
          : realStatSync(...args),
      );
    }

    /** Starts a mutation against the aged mutex and returns it still pending, boxed so the async return does not await it. */
    async function runWithMutexAge(
      ageMs: number,
    ): Promise<{ pending: Promise<unknown> }> {
      vi.useFakeTimers();
      vi.setSystemTime(NOW_MS);
      mkdirSync(join(mainRoot, '.claude/review-lock'), { recursive: true });
      writeFileSync(mutexPath, '', 'utf8');
      stubMutexAge(ageMs);
      const pending = service.mutate(() => ({
        state: HOLDER_STATE,
        result: null,
      }));
      await vi.advanceTimersByTimeAsync(0);
      return { pending };
    }

    it('keeps waiting on a mutex that is exactly at the staleness age', async () => {
      const { pending } = await runWithMutexAge(10_000);

      expect(existsSync(statePath)).toBe(false);
      await vi.advanceTimersByTimeAsync(100);
      await pending;
      expect(readState()).toEqual(HOLDER_STATE);
    });

    it('force-clears a mutex one millisecond past the staleness age at once', async () => {
      const { pending } = await runWithMutexAge(10_001);
      await pending;

      expect(readState()).toEqual(HOLDER_STATE);
    });
  });

  it('rethrows a mutex creation failure that is not "already exists"', async () => {
    vi.useFakeTimers();
    openSyncMock.mockImplementation((...args: Parameters<OpenSync>) => {
      if (args[0] === mutexPath) {
        throw Object.assign(new Error('permission denied'), {
          code: 'EACCES',
        });
      }
      return actualOpenSync(...args);
    });

    const pending = service.mutate(() => ({
      state: HOLDER_STATE,
      result: null,
    }));
    const expectation = expect(pending).rejects.toThrow('permission denied');
    await vi.advanceTimersByTimeAsync(11_000);
    await expectation;
  });

  it('paces the vanished-mutex retry branch instead of spinning', async () => {
    vi.useFakeTimers();
    mkdirSync(join(mainRoot, '.claude/review-lock'), { recursive: true });
    writeFileSync(mutexPath, '', 'utf8'); // mutex genuinely exists on disk

    // Simulate the mutex vanishing between the failed create and the stat,
    // repeatedly: the file genuinely exists on disk (so tryCreateMutex's
    // real openSync(path, 'wx') keeps throwing EEXIST), but the next 5
    // statSync calls are made to report it as gone, hitting the
    // `ageMs === undefined` branch over and over — the "rapid, repeated
    // create/remove race" the retry loop must pace against.
    let vanishedCallsRemaining = 5;
    statSync.mockImplementation((...args) => {
      if (vanishedCallsRemaining > 0) {
        vanishedCallsRemaining -= 1;
        return undefined;
      }
      return realStatSync(...args);
    });

    const pending = service.mutate(() => ({
      state: HOLDER_STATE,
      result: null,
    }));

    // Flush microtasks (but advance no real timer delay). A loop that
    // re-entered synchronously on every `ageMs === undefined` hit — no
    // `await` in that branch — would burn through all 5 mocked "vanished"
    // responses in this single tick. Awaiting `sleep(MUTEX_RETRY_MS)` on
    // the first hit suspends execution before a second `statSync` call
    // can happen.
    await vi.advanceTimersByTimeAsync(0);
    expect(statSync).toHaveBeenCalledTimes(1);
    expect(statSync).toHaveBeenCalledWith(mutexPath, {
      throwIfNoEntry: false,
    });

    // Remove the real mutex file, then advance past the paced retry delay
    // so the next tryCreateMutex succeeds. Only the first of the 5 mocked
    // "vanished" responses is ever actually consumed — the point of this
    // test is that the branch pauses after that first hit rather than
    // spinning through all of them synchronously (asserted above); the
    // remaining stubbed responses exist only so an unpaced loop
    // would have something to spin through.
    rmSync(mutexPath);
    await vi.advanceTimersByTimeAsync(5 * 50 + 50);
    await pending;
  });

  it('eventually throws when a vanished mutex never resolves (persistent race)', async () => {
    vi.useFakeTimers();
    mkdirSync(join(mainRoot, '.claude/review-lock'), { recursive: true });
    // The mutex genuinely exists on disk for the whole test, so
    // tryCreateMutex's real openSync(path, 'wx') keeps throwing EEXIST and
    // never succeeds. statSync is mocked to report it as permanently gone,
    // simulating a persistent create/remove race in which this process can
    // never resolve ageMs. That branch must still honour MUTEX_MAX_WAIT_MS:
    // pacing forever without checking it would hang this test rather than
    // reach the forced-clear-then-throw failure path.
    writeFileSync(mutexPath, '', 'utf8');
    statSync.mockImplementation(() => undefined);

    const pending = service.mutate(() => ({
      state: HOLDER_STATE,
      result: null,
    }));
    // Attach the rejection assertion before advancing timers, so the
    // rejection (which happens mid-advance) is never briefly unhandled.
    const expectation = expect(pending).rejects.toThrow(
      new Error(
        `Could not take the review-lock mutation mutex at ${mutexPath}: ` +
          'still held after a forced clear',
      ),
    );
    // Advance well past MUTEX_MAX_WAIT_MS (5000ms) twice over: once to
    // trip the forced clear, once more for the still-vanished retry to
    // hit the throw path.
    await vi.advanceTimersByTimeAsync(11_000);
    await expectation;
  });

  it('serializes concurrent mutations so neither overwrites the other', async () => {
    vi.useFakeTimers();

    const first = service.mutate((state) => ({
      state: {
        holder: state.holder,
        queue: [
          ...state.queue,
          { id: 'first', enqueuedAt: '2026-09-06T03:00:00.000Z' },
        ],
      },
      result: null,
    }));
    const second = service.mutate((state) => ({
      state: {
        holder: state.holder,
        queue: [
          ...state.queue,
          { id: 'second', enqueuedAt: '2026-09-06T03:00:01.000Z' },
        ],
      },
      result: null,
    }));
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all([first, second]);

    const written = readState() as ReviewLockState;
    expect(written.queue.map((entry) => entry.id).sort()).toEqual([
      'first',
      'second',
    ]);
  });
});
