import {
  GITIGNORED_AUTO_CREATE_SYMLINK_DIRS,
  GITIGNORED_DATA_DIRS,
  GITIGNORED_DRIFT_FILES,
} from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';

/** A path with any segment of one of these names is build output or dependencies. */
const BUILD_AND_DEPENDENCY_SEGMENTS: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
]);

/** A developer's IDE settings are kept, wherever the directory sits. */
const IDE_SETTINGS_SEGMENT = '.vscode';

/**
 * Locations another hygiene area covers (specs and plans), local data, and
 * Claude Code's own state. Each covers the path itself and everything under it.
 */
const EXCLUDED_LOCATIONS: readonly string[] = [
  'docs/plans',
  'docs/superpowers',
  '.superpowers',
  '.claude/worktrees',
  '.claude/review-lock',
  '.claude/settings.local.json',
  ...GITIGNORED_DATA_DIRS,
  ...GITIGNORED_AUTO_CREATE_SYMLINK_DIRS,
];

/** Gitignored config files a developer keeps on purpose, production variants included. */
const CONFIG_FILES: ReadonlySet<string> = new Set(GITIGNORED_DRIFT_FILES);

/**
 * The known untracked and ignored locations `local-hygiene` never offers as
 * scratch: they hold dependencies, build output, local data, configuration, IDE
 * settings or session state rather than leftovers.
 */
@Injectable()
export class ScratchExclusionsService {
  /** `path` is relative to its checkout; a trailing `/` is ignored. */
  isExcluded(path: string): boolean {
    const normalized = path.replace(/\/+$/v, '');
    const segments = normalized.split('/');
    if (
      segments.some(
        (segment) =>
          BUILD_AND_DEPENDENCY_SEGMENTS.has(segment) ||
          segment === IDE_SETTINGS_SEGMENT ||
          segment.startsWith('.env'),
      )
    ) {
      return true;
    }
    if (normalized.endsWith('.tsbuildinfo')) {
      return true;
    }
    // Every tool's `data` directory, including ones not listed in dev-workflow-shared.
    if (segments[0] === 'tools' && segments[2] === 'data') {
      return true;
    }
    if (CONFIG_FILES.has(normalized)) {
      return true;
    }
    return EXCLUDED_LOCATIONS.some(
      (location) =>
        normalized === location || normalized.startsWith(`${location}/`),
    );
  }
}
