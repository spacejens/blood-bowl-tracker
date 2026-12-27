// @ts-check
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import eslintPluginUnicorn from 'eslint-plugin-unicorn';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { maxFunctionParams } from './tools/eslint-rules/src/max-function-params.ts';
import { noDirectServiceInstantiation } from './tools/eslint-rules/src/no-direct-service-instantiation.ts';
import { noRawMatchesTable } from './tools/eslint-rules/src/no-raw-matches-table.ts';
import { noTestHelperImports } from './tools/eslint-rules/src/no-test-helper-imports.ts';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', 'eslint.config.ts'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.vitest,
      },
      sourceType: 'commonjs',
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'apps/discord-bot/test/*.ts',
            'apps/discord-bot/vitest.config.ts',
            'packages/api-client/test/*.ts',
            'packages/api-client/vitest.config.ts',
            'packages/api-contract/vitest.config.ts',
            'packages/api-server/test/*.ts',
            'packages/api-server/vitest.config.ts',
            'packages/cli-shared/test/*.ts',
            'packages/cli-shared/vitest.config.ts',
            'packages/config-loader/test/*.ts',
            'packages/config-loader/vitest.config.ts',
            'packages/db/drizzle.config.ts',
            'packages/db/test/*.ts',
            'packages/db/vitest.config.ts',
            'packages/dev-workflow-shared/test/*.ts',
            'packages/dev-workflow-shared/vitest.config.ts',
            'packages/discord-bot-usage/test/*.ts',
            'packages/discord-bot-usage/vitest.config.ts',
            'packages/discord-client/test/*.ts',
            'packages/discord-client/vitest.config.ts',
            'packages/domain-enums/vitest.config.ts',
            'packages/game-data/vitest.config.ts',
            'packages/game-data-queries/vitest.config.ts',
            'packages/game-events/test/*.ts',
            'packages/game-events/vitest.config.ts',
            'packages/import/test/*.ts',
            'packages/import/vitest.config.ts',
            'packages/import-tp-server/test/*.ts',
            'packages/import-tp-server/vitest.config.ts',
            'packages/import-shared/test/*.ts',
            'packages/import-shared/vitest.config.ts',
            'packages/logging/test/*.ts',
            'packages/logging/vitest.config.ts',
            'packages/parse-tp/test/*.ts',
            'packages/parse-tp/vitest.config.ts',
            'packages/parse-tp-feed/test/*.ts',
            'packages/parse-tp-feed/vitest.config.ts',
            'packages/production-access/test/*.ts',
            'packages/production-access/vitest.config.ts',
            'packages/read-bbl-mirror/test/*.ts',
            'packages/read-bbl-mirror/vitest.config.ts',
            'packages/review-harness/test/*.ts',
            'packages/review-harness/vitest.config.ts',
            'packages/scrape-tp/test/*.ts',
            'packages/scrape-tp/vitest.config.ts',
            'packages/test-support/vitest.config.ts',
            'packages/tp-paths/test/*.ts',
            'packages/tp-paths/vitest.config.ts',
            'tools/download-tp/test/*.ts',
            'tools/download-tp/vitest.config.ts',
            'tools/eslint-rules/vitest.config.ts',
            'tools/markdownlint-rules/vitest.config.ts',
            'tools/backup-cli/test/*.ts',
            'tools/backup-cli/vitest.config.ts',
            'tools/dev-workflow-cli/test/*.ts',
            'tools/dev-workflow-cli/vitest.config.ts',
            'tools/fs-utils-cli/test/*.ts',
            'tools/fs-utils-cli/vitest.config.ts',
            'tools/workflow-lint/test/*.ts',
            'tools/workflow-lint/vitest.config.ts',
            'tools/production-ops-cli/test/*.ts',
            'tools/production-ops-cli/vitest.config.ts',
            'tools/import-manual-planner-cli/test/*.ts',
            'tools/import-manual-planner-cli/vitest.config.ts',
            'tools/import-bbl/test/*.ts',
            'tools/import-bbl/vitest.config.ts',
            'tools/import-manual/test/*.ts',
            'tools/import-manual/vitest.config.ts',
            'tools/import-tp/test/*.ts',
            'tools/import-tp/vitest.config.ts',
            'tools/review-match/test/*.ts',
            'tools/review-match/vitest.config.ts',
            'tools/review-player/test/*.ts',
            'tools/review-player/vitest.config.ts',
            'tools/review-race/test/*.ts',
            'tools/review-race/vitest.config.ts',
            'tools/review-star-player/test/*.ts',
            'tools/review-star-player/vitest.config.ts',
          ],
          // The compiler options for the files listed above, which no
          // workspace's own tsconfig.json includes. tsconfig.base.json cannot
          // be named here directly: it matches no files at the root, which is
          // an error unless `files` is explicitly empty.
          defaultProject: 'tsconfig.eslint.json',
          // typescript-eslint caps the synthetic default project at 8 files
          // and then refuses to lint, because a large default project is slow.
          // The cap applies to each ESLint process. `pnpm lint` runs one per
          // workspace and stays well below it; the higher number is headroom
          // for an editor or a run from the root, which can open files from
          // several workspaces (though not every file listed above). A `test/`
          // directory that grows large gets its own tsconfig.json, extending
          // its package's tsconfig.test.json (create one if missing), and
          // loses its entry above, instead of this number being raised: its
          // files then belong to a real project and do not count toward the
          // cap.
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 50,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    plugins: {
      'simple-import-sort': simpleImportSort,
      unicorn: eslintPluginUnicorn,
      local: {
        rules: {
          'max-function-params': maxFunctionParams,
          'no-direct-service-instantiation': noDirectServiceInstantiation,
          'no-raw-matches-table': noRawMatchesTable,
          'no-test-helper-imports': noTestHelperImports,
        },
      },
    },
    rules: {
      'prettier/prettier': ['error', { endOfLine: 'auto' }],
      // NestJS modules are decorated classes with no members of their own.
      '@typescript-eslint/no-extraneous-class': [
        'error',
        { allowWithDecorator: true },
      ],
      // A number in a template string is safe. A missing value, a boolean or a
      // pattern is usually a mistake.
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        {
          allowAny: false,
          allowBoolean: false,
          allowNullish: false,
          allowNumber: true,
          allowRegExp: false,
        },
      ],
      // A leading underscore marks a parameter or variable that is
      // deliberately unused.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Specs reach private members as `service['logger']`; dot access to them
      // does not compile.
      '@typescript-eslint/dot-notation': [
        'error',
        {
          allowPrivateClassPropertyAccess: true,
          allowProtectedClassPropertyAccess: true,
        },
      ],
      // Rewrites a cast that only removes null or undefined to `x!`, which
      // no-non-null-assertion forbids.
      '@typescript-eslint/non-nullable-type-assertion-style': 'off',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'simple-import-sort/imports': 'error',
      'simple-import-sort/exports': 'error',
      'local/max-function-params': ['error', { max: 3 }],
      'local/no-test-helper-imports': 'error',
      // Built-in constructs over hand-rolled equivalents. Picked one by one
      // instead of taking unicorn's preset. prefer-iterator-to-array-at-end
      // and no-useless-iterator-to-array are left out: they go by the method
      // name, so they also report cheerio's toArray(), whose map and filter
      // pass their arguments in another order.
      'unicorn/no-unused-iterator-helper': 'error',
      'unicorn/prefer-group-by': 'error',
      'unicorn/prefer-iterator-helpers': 'error',
      'unicorn/prefer-iterator-to-array': 'error',
      'unicorn/prefer-promise-try': 'error',
      'unicorn/prefer-promise-with-resolvers': 'error',
      'unicorn/prefer-regexp-escape': 'error',
      'unicorn/prefer-set-has': 'error',
      'unicorn/prefer-set-methods': 'error',
    },
  },
  {
    // The v flag parses patterns strictly and reads text by code point.
    files: [
      '{apps,packages}/**/*.ts',
      'tools/{backup-cli,dev-workflow-cli,download-tp,eslint-rules,fs-utils-cli,import-bbl,import-tp,markdownlint-rules,production-ops-cli,workflow-lint}/**/*.ts',
    ],
    rules: {
      'require-unicode-regexp': ['error', { requireFlag: 'v' }],
    },
  },
  {
    files: ['**/*.ts'],
    ignores: [
      '**/*.spec.ts',
      '**/*.e2e-spec.ts',
      'apps/discord-bot/src/insights/fact-tree.ts',
    ],
    rules: {
      'max-lines': [
        'error',
        { max: 500, skipBlankLines: true, skipComments: true },
      ],
    },
  },
  {
    // Every production query that reads `matches` narrows it with isPlayed,
    // isUpcoming or isUnplayed. Test files and fixtures insert and read matches
    // directly. The one production exemption is the upsert write in
    // MatchesService, which carries its own disable comment.
    files: ['**/*.ts'],
    ignores: [
      '**/*.spec.ts',
      '**/*.e2e-spec.ts',
      '**/*.test-helpers.ts',
      '{apps,packages,tools}/*/test/**',
    ],
    rules: {
      'local/no-raw-matches-table': 'error',
    },
  },
  {
    files: ['**/*.spec.ts', '**/*.e2e-spec.ts'],
    rules: {
      'max-lines': [
        'error',
        { max: 1000, skipBlankLines: true, skipComments: true },
      ],
    },
  },
  {
    files: ['**/*.spec.ts', '**/*.e2e-spec.ts', '**/*.test-helpers.ts'],
    rules: {
      'local/no-direct-service-instantiation': 'error',
      // Asserting on a mock method reference (e.g.
      // `expect(mock.method).toHaveBeenCalledWith(...)`) trips unbound-method,
      // which only matters for real, `this`-bound methods — never for mocks.
      '@typescript-eslint/unbound-method': 'off',
    },
  },
);
