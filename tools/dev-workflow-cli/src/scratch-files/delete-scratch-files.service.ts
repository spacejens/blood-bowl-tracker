import { isAbsolute } from 'node:path';

import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { ScratchFileSystemService } from './scratch-file-system.service';
import type {
  DeleteScratchFilesResult,
  ScratchCandidate,
  ScratchCheckout,
  ScratchFileRef,
} from './scratch-file-types';
import { ScratchScanService } from './scratch-scan.service';

/** Shared with `main.ts`'s pre-Nest stdin gate, so both failure paths report identical wording. */
export const DELETE_SCRATCH_FILES_USAGE =
  'Usage: node dist/main.js delete-scratch-files ' +
  '(a JSON array of {checkout: "worktree" | "main", path} is read from stdin)';

const NOT_A_CANDIDATE =
  'not a current scratch candidate (tracked, excluded, missing, or not listed by list-scratch-files)';

/** Extra keys copied from the listing (`kind`, `sizeBytes`) are accepted and dropped. */
const inputSchema = z.array(
  z.object({ checkout: z.enum(['worktree', 'main']), path: z.string() }),
);

/**
 * `delete-scratch-files`: deletes exactly the entries it is handed, which the
 * developer confirmed in `local-hygiene`. As a second guard it re-runs the
 * scan and refuses anything a fresh `list-scratch-files` would not list, so a
 * tracked file, an excluded path or anything outside a checkout can never be
 * deleted, whatever the input says. A refused or failed entry never stops
 * the others.
 */
@Injectable()
export class DeleteScratchFilesService {
  constructor(
    private readonly scan: ScratchScanService,
    private readonly fileSystem: ScratchFileSystemService,
  ) {}

  async run(stdin: string): Promise<DeleteScratchFilesResult> {
    const requests = this.parse(stdin);
    const { candidates } = await this.scan.scan();
    const byKey = new Map<string, ScratchCandidate>(
      candidates.map((candidate) => [
        this.key(candidate.checkout, candidate.path),
        candidate,
      ]),
    );

    const deleted: ScratchFileRef[] = [];
    const refused: (ScratchFileRef & { reason: string })[] = [];
    const failed: (ScratchFileRef & { error: string })[] = [];
    const seen = new Set<string>();
    for (const { checkout, path } of requests) {
      const request: ScratchFileRef = { checkout, path };
      const key = this.key(checkout, path);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);

      const problem = this.pathProblem(path);
      const candidate = byKey.get(key);
      if (problem !== undefined || candidate === undefined) {
        refused.push({ ...request, reason: problem ?? NOT_A_CANDIDATE });
        continue;
      }
      try {
        this.fileSystem.remove(candidate.absolutePath);
        deleted.push(request);
      } catch (error: unknown) {
        failed.push({
          ...request,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { deleted, refused, failed };
  }

  private parse(stdin: string): readonly ScratchFileRef[] {
    let parsed: unknown;
    try {
      parsed = JSON.parse(stdin);
    } catch {
      throw new Error(`${DELETE_SCRATCH_FILES_USAGE} (bad JSON)`);
    }
    const input = inputSchema.safeParse(parsed);
    if (!input.success) {
      throw new Error(`${DELETE_SCRATCH_FILES_USAGE} (unexpected shape)`);
    }
    return input.data;
  }

  /** A directory may be named with or without its trailing `/`. */
  private key(checkout: ScratchCheckout, path: string): string {
    return `${checkout}:${path.replace(/\/+$/v, '')}`;
  }

  private pathProblem(path: string): string | undefined {
    if (path.trim() === '') {
      return 'empty path';
    }
    if (isAbsolute(path)) {
      return 'absolute path: pass a path relative to its checkout';
    }
    if (path.split(/[\\\/]/v).includes('..')) {
      return "path contains a '..' segment";
    }
    return undefined;
  }
}
