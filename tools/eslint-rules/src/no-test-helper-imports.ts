import type { Rule } from 'eslint';

/**
 * Matches a module source ending in `.test-helpers`, `.test-helpers.js`, or
 * `.test-helpers.ts` (relative specifiers, e.g. `'./foo-mock.test-helpers'`),
 * or ending in a bare `test-helpers` path segment (a package subpath export,
 * e.g. `'@blood-bowl-tracker/db/test-helpers'`). The `(^|[./])` prefix
 * requires the match to start a path segment, so it doesn't fire on an
 * unrelated specifier that merely ends with those letters (e.g.
 * `'./not-test-helpers'`).
 */
const TEST_HELPER_SOURCE = /(^|[./])test-helpers(\.[jt]s)?$/;

/**
 * The workspace package that holds nothing but test-only helpers, imported by
 * its name or by a path into it.
 */
const TEST_SUPPORT_SOURCE = /^@blood-bowl-tracker\/test-support(\/|$)/;

/**
 * A file is itself a test file — and therefore allowed to import test
 * helpers — if it is a `*.spec.ts`, `*.e2e-spec.ts`, or `*.test-helpers.ts`
 * file, or if it sits directly inside a package's top-level `test/`
 * directory, i.e. `packages/<name>/test/*.ts`, `apps/<name>/test/*.ts`, or
 * `tools/<name>/test/*.ts`. That directory is this repo's dedicated home for
 * Vitest plumbing that isn't itself named with one of those suffixes — e.g. a
 * `test/setup.ts` or an e2e suite's `test/global-setup.ts` and
 * `test/e2e-database.ts` — never for production code, matching the
 * non-recursive `<package>/test/*.ts` globs already used for
 * `allowDefaultProject` in `eslint.config.ts`. The path is anchored to a
 * top-level `test/` directory directly under one of the three workspace
 * roots, not any `test/` path segment at arbitrary depth — otherwise a
 * production file nested under its own `test/` subdirectory (e.g.
 * `apps/discord-bot/src/test/helpers.ts`) would be wrongly treated as
 * test-only.
 */
const TEST_FILE =
  /(?:\.(spec|e2e-spec|test-helpers)\.ts|(?:^|\/)(?:packages|apps|tools)\/[^/]+\/test\/[^/]+\.ts)$/;

const MESSAGE =
  'Test helpers (*.test-helpers.ts and @blood-bowl-tracker/test-support) are test-only and must not be imported by production code. Move the logic into a real module if production needs it.';

/**
 * Forbids production (non-test) code from importing `*.test-helpers.ts`
 * modules or the `@blood-bowl-tracker/test-support` package. Test helpers
 * are excluded from coverage and meant only for use by `*.spec.ts` /
 * `*.e2e-spec.ts` files (and other test helpers); production code depending
 * on them would smuggle test-only logic into the real build.
 *
 * Deliberately self-aware via `context.filename`: it skips reporting when the
 * importing file is itself a test file, rather than relying on
 * `eslint.config.ts` file-glob scoping. This is more robust than a glob-based
 * approach — the rule stays correct even if it were ever registered globally
 * or the config's file globs drifted out of sync with the test-file naming
 * convention.
 *
 * Covers static `import ... from '...'`, `export ... from '...'`, and
 * `export * from '...'` — the cases that matter for this repo, which does not
 * use `require(...)` or dynamic `import(...)` for its own modules.
 */
export const noTestHelperImports: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'forbid production code from importing test-only helper modules',
    },
    schema: [],
  },
  create(context): Rule.RuleListener {
    if (TEST_FILE.test(context.filename)) {
      return {};
    }
    // ESTree's own `source` may be left out, `null` or `undefined`.
    function check(
      node: Rule.Node & { source?: { value?: unknown } | null | undefined },
    ) {
      const source = node.source;
      if (
        source &&
        typeof source.value === 'string' &&
        (TEST_HELPER_SOURCE.test(source.value) ||
          TEST_SUPPORT_SOURCE.test(source.value))
      ) {
        context.report({ node, message: MESSAGE });
      }
    }
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
    };
  },
};
