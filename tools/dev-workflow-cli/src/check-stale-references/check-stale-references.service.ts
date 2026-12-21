import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';

import {
  KnownReferences,
  KnownReferencesService,
} from './known-references.service';
import {
  ExtractedReference,
  ReferenceExtractorService,
  ReferenceKind,
} from './reference-extractor.service';

export interface StaleReferenceFinding {
  /** Repo-relative file the reference is in. */
  readonly file: string;
  readonly line: number;
  readonly reference: string;
  readonly kind: ReferenceKind;
}

export interface CheckStaleReferencesResult {
  readonly findings: readonly StaleReferenceFinding[];
}

/**
 * Finds references in `CLAUDE.md` and every `.claude/skills/<name>/SKILL.md`
 * that no longer resolve in this checkout: a repo path that does not exist,
 * a root pnpm script that is not defined, or a workspace name no package
 * has. Heuristic: the caller verifies each finding by hand.
 */
@Injectable()
export class CheckStaleReferencesService {
  constructor(
    private readonly gitRoots: GitRootsService,
    private readonly extractor: ReferenceExtractorService,
    private readonly known: KnownReferencesService,
  ) {}

  async run(): Promise<CheckStaleReferencesResult> {
    const { worktreeRoot } = await this.gitRoots.resolve();
    const known = this.known.load(worktreeRoot);
    const findings: StaleReferenceFinding[] = [];
    for (const file of this.filesToScan(worktreeRoot)) {
      const text = readFileSync(join(worktreeRoot, file), 'utf8');
      for (const reference of this.extractor.extract(text)) {
        if (this.isStale(reference, known, worktreeRoot)) {
          findings.push({ file, ...reference });
        }
      }
    }
    return { findings };
  }

  private filesToScan(root: string): readonly string[] {
    const files = existsSync(join(root, 'CLAUDE.md')) ? ['CLAUDE.md'] : [];
    const skillsDir = join(root, '.claude', 'skills');
    if (!existsSync(skillsDir)) {
      return files;
    }
    const skills = readdirSync(skillsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `.claude/skills/${entry.name}/SKILL.md`)
      .filter((file) => existsSync(join(root, file)))
      .sort((a, b) => a.localeCompare(b));
    return [...files, ...skills];
  }

  private isStale(
    reference: ExtractedReference,
    known: KnownReferences,
    root: string,
  ): boolean {
    switch (reference.kind) {
      case 'path':
        return !existsSync(join(root, reference.reference));
      case 'script':
        return !known.scripts.has(reference.reference);
      case 'workspace':
        return !known.workspaces.has(reference.reference);
    }
  }
}
