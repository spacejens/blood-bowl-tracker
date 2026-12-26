// @ts-check
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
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
  ...tseslint.configs.recommendedTypeChecked,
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
            'packages/game-data/test/*.ts',
            'packages/game-data/vitest.config.ts',
            'packages/game-data-queries/test/*.ts',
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
          // typescript-eslint caps the synthetic default project at 8 files
          // and then refuses to lint, because a large default project is slow.
          // packages/game-data/test alone is past that: it holds one e2e spec
          // per feature area plus the shared setup/database helpers. Raised
          // rather than worked around, since the alternative — a tsconfig
          // project covering every `test/` directory — would be considerably
          // more configuration for the same result.
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 50,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    plugins: {
      'simple-import-sort': simpleImportSort,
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
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/array-type': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/prefer-nullish-coalescing': 'error',
      '@typescript-eslint/prefer-optional-chain': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
      'simple-import-sort/imports': 'error',
      'simple-import-sort/exports': 'error',
      'local/max-function-params': ['error', { max: 3 }],
      'local/no-test-helper-imports': 'error',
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
    // Tests may assert a value they have just set up; production code handles
    // its absence.
    files: ['**/*.ts'],
    ignores: [
      '**/*.spec.ts',
      '**/*.e2e-spec.ts',
      '**/*.test-helpers.ts',
      '{apps,packages,tools}/*/test/**',
    ],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
  {
    // These builders are generic over the schemas or tables passed to them,
    // and return types that zod, oRPC and drizzle compute from those
    // arguments. A hand-written copy of such a type would be long, hard to
    // read and coupled to library internals, so inference states it instead.
    files: [
      'packages/api-contract/src/upsert-procedure.ts',
      'packages/api-contract/src/batch-upsert-procedure.ts',
      'packages/db/src/schema/history.ts',
      'packages/db/src/schema/external-ids-table.ts',
    ],
    rules: {
      '@typescript-eslint/explicit-module-boundary-types': 'off',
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
