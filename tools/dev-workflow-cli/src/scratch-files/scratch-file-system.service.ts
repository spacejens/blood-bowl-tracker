import {
  lstatSync,
  readdirSync,
  rmSync,
  type Stats,
  unlinkSync,
} from 'node:fs';

import { Injectable } from '@nestjs/common';

export interface FileFacts {
  readonly isDirectory: boolean;
  readonly isSymbolicLink: boolean;
  readonly sizeBytes: number;
}

export interface DirectoryChild {
  readonly name: string;
  /** False for a symlink, even one pointing at a directory. */
  readonly isDirectory: boolean;
}

/**
 * The scratch-file subcommands' only access to the disk, so every other
 * service can be tested against a mock. Nothing here follows a symlink: a
 * link is described, listed and removed as itself, so a scan or a deletion
 * never reaches outside the checkout through one.
 */
@Injectable()
export class ScratchFileSystemService {
  /**
   * `undefined` when nothing is at `absolutePath`, including when a parent of
   * it is no longer a directory. Any other failure still throws.
   */
  lstat(absolutePath: string): FileFacts | undefined {
    let stat: Stats | undefined;
    try {
      stat = lstatSync(absolutePath, { throwIfNoEntry: false });
    } catch (error: unknown) {
      if (this.isMissingPath(error)) {
        return undefined;
      }
      throw error;
    }
    if (stat === undefined) {
      return undefined;
    }
    return {
      isDirectory: stat.isDirectory(),
      isSymbolicLink: stat.isSymbolicLink(),
      sizeBytes: stat.size,
    };
  }

  /**
   * A directory that is gone, or is no longer a directory, lists as empty so
   * one vanished directory does not abort a whole scan. Any other failure,
   * such as a permission error, still throws.
   */
  readDirectory(absolutePath: string): readonly DirectoryChild[] {
    try {
      return readdirSync(absolutePath, { withFileTypes: true })
        .map((child) => ({
          name: child.name,
          isDirectory: child.isDirectory(),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (error: unknown) {
      if (this.isMissingPath(error)) {
        return [];
      }
      throw error;
    }
  }

  private isMissingPath(error: unknown): boolean {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR';
  }

  /** Removes a file or symlink, or a real directory with its contents. */
  remove(absolutePath: string): void {
    const facts = this.lstat(absolutePath);
    if (facts === undefined) {
      throw new Error(`nothing to remove at ${absolutePath}`);
    }
    if (facts.isDirectory) {
      // `rmSync` unlinks symlinks inside the tree rather than following them.
      rmSync(absolutePath, { recursive: true });
      return;
    }
    unlinkSync(absolutePath);
  }
}
