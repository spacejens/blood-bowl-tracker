// Shared Stryker Mutator config for `pnpm mutate <package-dir>`. The script
// runs Stryker with the package directory as cwd, so every relative path
// below, and the package's own vitest.config.ts and tsconfig.json, resolve
// inside that package.
export default {
  // Stryker's default plugin discovery looks in the mutated package's own
  // node_modules, where the root-level plugins are not installed, so they are
  // resolved from here and passed explicitly.
  plugins: [
    import.meta.resolve('@stryker-mutator/vitest-runner'),
    import.meta.resolve('@stryker-mutator/typescript-checker'),
  ],
  testRunner: 'vitest',
  // Drops mutants that do not compile instead of reporting them as survived.
  checkers: ['typescript'],
  tsconfigFile: 'tsconfig.json',
  coverageAnalysis: 'perTest',
  // progress gives feedback during long runs; clear-text and html are the
  // reports.
  reporters: ['progress', 'clear-text', 'html'],
  // Mirrors the packages' coverage excludes in vitest.config.ts.
  mutate: [
    'src/**/*.ts',
    '!src/**/*.spec.ts',
    '!src/**/*.test-helpers.ts',
    '!src/**/*.module.ts',
  ],
  // Re-runs only retest mutants whose code or covering tests changed.
  incremental: true,
  incrementalFile: 'reports/mutation/stryker-incremental.json',
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
};
