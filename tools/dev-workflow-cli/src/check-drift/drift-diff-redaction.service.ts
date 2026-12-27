import { Injectable } from '@nestjs/common';

/** A `diff` line that carries file content starts with one of these. */
const DIFF_CONTENT_PREFIX = /^[<>] /v;
const PREFIX_LENGTH = 2;

/** `.env`-style assignment, e.g. `DATABASE_URL=postgres://...`. */
const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/v;

/** JSON5-style key, quoted or bare, e.g. `apiToken:` or `'apiToken':`. */
const JSON5_KEY = /^\s*(['"]?)([A-Za-z_][\w.\-]*)\1\s*:/v;

/**
 * JSON5 punctuation that opens or closes a structure. Such a line can never
 * hold a leaf value, so it is safe to show as-is and keeps the diff readable.
 */
const STRUCTURAL_BODIES = new Set(['{', '}', '[', ']', '},', '],', '']);

/**
 * Rewrites `diff` output over gitignored config files so no secret value
 * survives into the caller's output. A recognized key/value line keeps its
 * key and loses its value; anything else that carries file content is
 * replaced wholesale, since it may continue a secret. Only hunk headers,
 * separators, and structural punctuation pass through verbatim.
 */
@Injectable()
export class DriftDiffRedactionService {
  redact(diff: string): string {
    return diff
      .split('\n')
      .map((line) => this.redactLine(line))
      .join('\n');
  }

  private redactLine(line: string): string {
    if (!DIFF_CONTENT_PREFIX.test(line)) {
      // Hunk header (`2c2`), separator (`---`): never file content.
      return line;
    }
    const prefix = line.slice(0, PREFIX_LENGTH);
    const body = line.slice(PREFIX_LENGTH);
    if (STRUCTURAL_BODIES.has(body.trim())) {
      return line;
    }
    const envKey = ENV_ASSIGNMENT.exec(body)?.[1];
    if (envKey !== undefined) {
      return `${prefix}${envKey} (value changed)`;
    }
    const jsonKey = JSON5_KEY.exec(body)?.[2];
    if (jsonKey !== undefined) {
      // Preserve the original indentation so a redacted line still lines up
      // with its surrounding structural (unredacted) JSON5 punctuation.
      // Whitespace cannot carry a secret, so this is safe to keep.
      const indent = /^\s*/v.exec(body)?.[0] ?? '';
      return `${prefix}${indent}${jsonKey} (value changed)`;
    }
    // Fail closed: an unrecognized line may continue a secret value.
    return `${prefix}(content changed)`;
  }
}
