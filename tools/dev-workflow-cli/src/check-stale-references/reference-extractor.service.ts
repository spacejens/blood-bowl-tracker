import {
  GITIGNORED_AUTO_CREATE_SYMLINK_DIRS,
  GITIGNORED_DATA_DIRS,
  GITIGNORED_DRIFT_FILES,
} from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';

export type ReferenceKind = 'path' | 'script' | 'workspace';

export interface ExtractedReference {
  /** 1-based line number in the scanned text. */
  readonly line: number;
  readonly reference: string;
  readonly kind: ReferenceKind;
}

type Candidate = Omit<ExtractedReference, 'line'>;

const PATH_PREFIXES = ['apps/', 'packages/', 'tools/', 'docs/', '.claude/'];

/** A glob or a placeholder such as `<name>` or `...`. */
const PLACEHOLDER = /[*?\{\}<>$\[\]…]|\.\.\./v;

/** Path segments that are build output or local data, never committed. */
const GENERATED_SEGMENTS = new Set([
  'dist',
  'data',
  'node_modules',
  'coverage',
]);

/** Gitignored locations a checkout may or may not have. */
const IGNORED_PATHS = [
  'docs/plans',
  'docs/superpowers',
  'docs/schemaspy-output',
  'tools/review-match/output',
  'tools/review-player/output',
  'tools/review-race/output',
  'tools/review-star-player/output',
  '.claude/worktrees',
  '.claude/review-lock',
  '.claude/settings.local.json',
  ...GITIGNORED_DRIFT_FILES,
  ...GITIGNORED_DATA_DIRS,
  ...GITIGNORED_AUTO_CREATE_SYMLINK_DIRS,
];

/** pnpm's own commands, which are not package.json scripts. */
const PNPM_BUILTINS = new Set([
  'add',
  'approve-builds',
  'audit',
  'bin',
  'config',
  'create',
  'dedupe',
  'deploy',
  'dlx',
  'doctor',
  'env',
  'exec',
  'fetch',
  'i',
  'import',
  'init',
  'install',
  'licenses',
  'link',
  'list',
  'ls',
  'outdated',
  'pack',
  'patch',
  'patch-commit',
  'prune',
  'publish',
  'rebuild',
  'remove',
  'rm',
  'root',
  'run',
  'self-update',
  'setup',
  'store',
  'unlink',
  'up',
  'update',
  'why',
]);

const SCRIPT = /(?:^|[^\w@\/.\-])pnpm\s+(?:run\s+)?([a-z][\w:.\-]*)/gv;
const WORKSPACE = /@blood-bowl-tracker\/([a-z0-9][a-z0-9\-]*)/gv;
const BACKTICK_SPAN = /`([^`]+)`/gv;
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/v;
const TOKEN_SEPARATORS = /[\s=\(\),'"]+/v;

/**
 * Pulls candidate references out of a markdown file: repo paths, root pnpm
 * scripts and workspace package names. Only code is read: backtick spans on
 * ordinary lines and whole lines inside fenced blocks. Paths that are globs,
 * placeholders, build output or gitignored are left out, since a checkout
 * may legitimately lack them. Pure; a heuristic by design.
 */
@Injectable()
export class ReferenceExtractorService {
  extract(text: string): readonly ExtractedReference[] {
    const references: ExtractedReference[] = [];
    let openFence: string | undefined;
    text.split('\n').forEach((content, index) => {
      const [, run, info] = FENCE.exec(content) ?? [];
      if (run !== undefined && info !== undefined) {
        if (openFence === undefined) {
          if (this.opensFence(run, info)) {
            openFence = run;
            return;
          }
        } else if (this.closesFence(openFence, run, info)) {
          openFence = undefined;
          return;
        }
      }
      const code =
        openFence !== undefined
          ? [content]
          : this.firstGroups(content, BACKTICK_SPAN);
      const seen = new Set<string>();
      for (const candidate of code.flatMap((span) => this.candidatesIn(span))) {
        const key = `${candidate.kind}\u0000${candidate.reference}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        references.push({ line: index + 1, ...candidate });
      }
    });
    return references;
  }

  /** CommonMark: a backtick fence's info string may not contain a backtick. */
  private opensFence(run: string, info: string): boolean {
    return !run.startsWith('`') || !info.includes('`');
  }

  /** CommonMark: same character, at least as long, nothing but whitespace after. */
  private closesFence(open: string, run: string, rest: string): boolean {
    return run.startsWith(open) && rest.trim() === '';
  }

  private candidatesIn(code: string): readonly Candidate[] {
    return [
      ...this.pathsIn(code).map((reference) => ({
        reference,
        kind: 'path' as const,
      })),
      ...this.scriptsIn(code).map((reference) => ({
        reference,
        kind: 'script' as const,
      })),
      ...this.workspacesIn(code).map((reference) => ({
        reference,
        kind: 'workspace' as const,
      })),
    ];
  }

  private pathsIn(code: string): readonly string[] {
    return code
      .split(TOKEN_SEPARATORS)
      .map((token) => this.cleanPath(token))
      .filter((path) => this.isCheckablePath(path));
  }

  private cleanPath(token: string): string {
    return token
      .replace(/^\.\//v, '')
      .replace(/[.,;:]+$/v, '')
      .replace(/#.*$/v, '')
      .replace(/:\d+(?:-\d+)?$/v, '');
  }

  private isCheckablePath(path: string): boolean {
    if (!PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      return false;
    }
    if (PLACEHOLDER.test(path)) {
      return false;
    }
    const segments = path.split('/').filter((segment) => segment !== '');
    if (segments.some((segment) => GENERATED_SEGMENTS.has(segment))) {
      return false;
    }
    if ((segments.at(-1) ?? '').startsWith('.env')) {
      return false;
    }
    const normalized = segments.join('/');
    return !IGNORED_PATHS.some(
      (ignored) =>
        normalized === ignored || normalized.startsWith(`${ignored}/`),
    );
  }

  private scriptsIn(code: string): readonly string[] {
    return this.firstGroups(code, SCRIPT)
      .map((script) => script.replace(/[.:]+$/v, ''))
      .filter((script) => !PNPM_BUILTINS.has(script));
  }

  private workspacesIn(code: string): readonly string[] {
    return this.firstGroups(code, WORKSPACE).map(
      (name) => `@blood-bowl-tracker/${name}`,
    );
  }

  /** The first group of every match of `pattern` in `text`. */
  private firstGroups(text: string, pattern: RegExp): string[] {
    return text
      .matchAll(pattern)
      .map((match) => match[1])
      .filter((group) => group !== undefined)
      .toArray();
  }
}
