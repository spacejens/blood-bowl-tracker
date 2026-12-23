import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import * as messages from './error-messages';

/** Every production source of the bot except the message module itself. */
function productionSources(): string[] {
  return readdirSync(__dirname, { recursive: true, encoding: 'utf8' })
    .filter(
      (path) =>
        path.endsWith('.ts') &&
        !path.endsWith('.spec.ts') &&
        !path.endsWith('.test-helpers.ts') &&
        path !== 'error-messages.ts',
    )
    .map((path) => join(__dirname, path));
}

/** `file:line` of each use of a message constant, imports not counted. */
function collectReferences(): Map<string, string[]> {
  const references = new Map<string, string[]>(
    Object.keys(messages).map((name) => [name, []]),
  );
  for (const path of productionSources()) {
    const text = readFileSync(path, 'utf8');
    if (!text.includes('error-messages')) {
      continue;
    }
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) {
        return;
      }
      if (ts.isIdentifier(node)) {
        const { line } = source.getLineAndCharacterOfPosition(node.end);
        references
          .get(node.text)
          ?.push(`${relative(__dirname, path)}:${line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return references;
}

describe('error-messages', () => {
  const values = Object.entries(messages);

  it('gives every constant a non-empty string value', () => {
    for (const [name, value] of values) {
      expect(typeof value, name).toBe('string');
      expect((value as string).length, name).toBeGreaterThan(0);
    }
  });

  it('uses distinct text for every constant', () => {
    const seen = new Map<string, string>();
    for (const [name, value] of values) {
      const prior = seen.get(value);
      if (prior) {
        expect(prior, `${name} duplicates ${prior ?? ''}`).toBeUndefined();
      }
      seen.set(value, name);
    }
  });

  it('uses every constant in exactly one place in production code', () => {
    const violations = [...collectReferences()]
      .filter(([, places]) => places.length !== 1)
      .map(([name, places]) => `${name}: ${places.join(', ') || 'unused'}`);

    expect(violations).toEqual([]);
  });
});
