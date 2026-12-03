import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  ProcessRunnerService,
  TIMED_OUT_EXIT_CODE,
} from './process-runner.service';

describe('ProcessRunnerService', () => {
  let service: ProcessRunnerService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ProcessRunnerService],
    }).compile();
    service = moduleRef.get(ProcessRunnerService);
  });

  it('returns exit code 0 with captured stdout for a successful command', async () => {
    const result = await service.run(process.execPath, [
      '-e',
      'process.stdout.write("hello")',
    ]);

    expect(result).toEqual({ exitCode: 0, stdout: 'hello', stderr: '' });
  });

  it('resolves (rather than throwing) with the exit code for a failing command', async () => {
    const result = await service.run(process.execPath, [
      '-e',
      'process.stderr.write("boom"); process.exit(3)',
    ]);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toBe('boom');
    expect(result.stdout).toBe('');
  });

  it('rejects when the command cannot be spawned at all', async () => {
    await expect(
      service.run('definitely-not-a-real-binary-xyz', []),
    ).rejects.toThrow();
  });

  it('captures output larger than the default 1 MiB buffer', async () => {
    const result = await service.run(process.execPath, [
      '-e',
      "process.stdout.write('x'.repeat(2 * 1024 * 1024))",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.length).toBe(2 * 1024 * 1024);
  });

  it('resolves with TIMED_OUT_EXIT_CODE (rather than hanging or rejecting) when timeoutMs elapses', async () => {
    const result = await service.run(
      process.execPath,
      ['-e', 'setTimeout(() => {}, 5000)'],
      50,
    );

    expect(result.exitCode).toBe(TIMED_OUT_EXIT_CODE);
    expect(TIMED_OUT_EXIT_CODE).toBe(-1);
  });

  it('does not time out a command that finishes within timeoutMs', async () => {
    const result = await service.run(
      process.execPath,
      ['-e', 'process.stdout.write("hello")'],
      5000,
    );

    expect(result).toEqual({ exitCode: 0, stdout: 'hello', stderr: '' });
  });

  it('escalates to SIGKILL (and still resolves, bounded) when the child ignores SIGTERM', async () => {
    const startedAt = Date.now();

    const result = await service.run(
      process.execPath,
      ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);'],
      50,
    );

    expect(result.exitCode).toBe(TIMED_OUT_EXIT_CODE);
    // Bounded by timeoutMs + the SIGKILL grace period, not left hanging
    // indefinitely because the child trapped SIGTERM.
    expect(Date.now() - startedAt).toBeLessThan(4_000);
  });

  it('passes a custom environment to the child when given one', async () => {
    const result = await service.runWithOptions(
      process.execPath,
      ['-e', 'process.stdout.write(String(process.env.RUNNER_TEST_VAR))'],
      { env: { RUNNER_TEST_VAR: 'custom' } },
    );

    expect(result.stdout).toBe('custom');
  });
});
