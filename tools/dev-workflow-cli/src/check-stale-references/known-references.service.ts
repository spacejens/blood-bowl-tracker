import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';
import { z } from 'zod';

/** The workspace folders, matching `pnpm-workspace.yaml`. */
const WORKSPACE_GROUPS = ['apps', 'packages', 'tools'];

const packageManifestSchema = z.object({
  name: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

type PackageManifest = z.infer<typeof packageManifestSchema>;

export interface KnownReferences {
  /** Script names in the root `package.json`. */
  readonly scripts: ReadonlySet<string>;
  /** Package names of every workspace. */
  readonly workspaces: ReadonlySet<string>;
}

/** Reads the root scripts and workspace names a checkout defines. */
@Injectable()
export class KnownReferencesService {
  load(root: string): KnownReferences {
    const scripts = new Set(
      Object.keys(this.read(join(root, 'package.json')).scripts ?? {}),
    );
    const workspaces = new Set<string>();
    for (const group of WORKSPACE_GROUPS) {
      const dir = join(root, group);
      if (!existsSync(dir)) {
        continue;
      }
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const manifest = join(dir, entry.name, 'package.json');
        if (!entry.isDirectory() || !existsSync(manifest)) {
          continue;
        }
        const { name } = this.read(manifest);
        if (name !== undefined) {
          workspaces.add(name);
        }
      }
    }
    return { scripts, workspaces };
  }

  private read(path: string): PackageManifest {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const parsed = packageManifestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`${path} is not a readable package.json`);
    }
    return parsed.data;
  }
}
