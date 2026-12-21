import type { Rule } from 'eslint';
import type * as ESTree from 'estree';

const DB_PACKAGE = '@blood-bowl-tracker/db';

/** Query-builder methods that read the table passed as their first argument. */
const READ_METHODS = new Set([
  'from',
  'innerJoin',
  'leftJoin',
  'rightJoin',
  'fullJoin',
  'crossJoin',
  'innerJoinLateral',
  'leftJoinLateral',
  'crossJoinLateral',
]);

/** Query-builder methods that write the table; not reads, so never reported. */
const WRITE_METHODS = new Set(['insert', 'update', 'delete']);

/** Helpers whose call on `matches` makes a read in the same function safe. */
const FILTERS = new Set(['isPlayed', 'isUpcoming']);

/** Helpers that take `matches` as an argument without reading it. */
const EXEMPT_CALLEES = new Set([...FILTERS, 'playedAtOf']);

const MESSAGE =
  'Read the matches table through isPlayed(matches) or isUpcoming(matches) from @blood-bowl-tracker/db in the same function: an upcoming match has no result yet, so a query without the filter counts it as played.';

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

/** TypeScript wrappers that do not change which value an expression is. */
const WRAPPER_TYPES = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

type DbImports = {
  /** Local names by exported name, for `import { x as y }`. */
  named: Map<string, Set<string>>;
  /** Local names of `import * as db`. */
  namespaces: Set<string>;
};

function dbImports(program: ESTree.Program): DbImports {
  const imports: DbImports = { named: new Map(), namespaces: new Set() };
  for (const statement of program.body) {
    if (
      statement.type !== 'ImportDeclaration' ||
      statement.source.value !== DB_PACKAGE
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (specifier.type === 'ImportNamespaceSpecifier') {
        imports.namespaces.add(specifier.local.name);
      } else if (
        specifier.type === 'ImportSpecifier' &&
        specifier.imported.type === 'Identifier'
      ) {
        const names =
          imports.named.get(specifier.imported.name) ?? new Set<string>();
        names.add(specifier.local.name);
        imports.named.set(specifier.imported.name, names);
      }
    }
  }
  return imports;
}

const unwrap = (node: ESTree.Node | undefined): ESTree.Node | undefined => {
  let current = node;
  while (current && WRAPPER_TYPES.has(current.type)) {
    current = (current as unknown as { expression: ESTree.Node }).expression;
  }
  return current;
};

/**
 * Forbids reading the `matches` table without narrowing it to played or
 * upcoming matches. A match exists before it is played, and its
 * `winning_match_team_id` is NULL until then, which a query that forgets the
 * filter would count as a draw. Tracks `matches` imported from
 * `@blood-bowl-tracker/db`, by name, renamed or through a namespace import
 * (`db.matches`), and reports every reference to it except:
 *
 * - a column access (`matches.id`);
 * - an argument to `isPlayed`/`isUpcoming`/`playedAtOf`;
 * - the argument of `.insert`/`.update`/`.delete`;
 * - the table argument of `.from(matches)` / `.<x>Join(matches, …)` when the
 *   same function body (nested functions excluded) also calls
 *   `isPlayed(matches)` or `isUpcoming(matches)`.
 *
 * Everything else is reported: generic helpers (`countRows(db, matches)`),
 * `alias(matches, …)`, arrays, objects, spreads, casts and aliasing
 * (`const m = matches`). The relational API `<db>.query.matches` is reported
 * unless the same function body calls the filter. Files whose path ends with
 * an entry of the `allow` option (the writer services that own the table) are
 * skipped. Test files are left out by the file globs in `eslint.config.ts`,
 * as fixtures insert matches directly.
 */
export const noRawMatchesTable: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'require isPlayed/isUpcoming wherever the matches table is read',
    },
    schema: [
      {
        type: 'object',
        properties: {
          allow: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options[0] ?? {}) as { allow?: string[] };
    const filename = context.filename.replaceAll('\\', '/');
    if ((options.allow ?? []).some((suffix) => filename.endsWith(suffix))) {
      return {};
    }
    const { sourceCode } = context;
    let imports: DbImports = { named: new Map(), namespaces: new Set() };
    const reported = new Set<ESTree.Node>();

    /** `name` or `<namespace>.name` refers to the db package's export. */
    const isDbExport = (
      node: ESTree.Node | undefined,
      ...exportNames: string[]
    ): boolean => {
      if (node?.type === 'Identifier') {
        return exportNames.some((name) =>
          imports.named.get(name)?.has(node.name),
        );
      }
      return (
        node?.type === 'MemberExpression' &&
        !node.computed &&
        node.object.type === 'Identifier' &&
        imports.namespaces.has(node.object.name) &&
        node.property.type === 'Identifier' &&
        exportNames.includes(node.property.name)
      );
    };

    const isFilterCall = (node: ESTree.Node): boolean =>
      node.type === 'CallExpression' &&
      isDbExport(node.callee, ...FILTERS) &&
      isDbExport(unwrap(node.arguments[0]), 'matches');

    /** Whether the function body (not its nested functions) calls a filter. */
    const containsFilterCall = (root: ESTree.Node): boolean => {
      const stack: ESTree.Node[] = [root];
      while (stack.length > 0) {
        const node = stack.pop()!;
        if (isFilterCall(node)) return true;
        for (const key of sourceCode.visitorKeys[node.type] ?? []) {
          const child = (node as unknown as Record<string, unknown>)[key];
          for (const c of Array.isArray(child) ? child : [child]) {
            const candidate = c as ESTree.Node | null;
            if (
              candidate &&
              typeof candidate.type === 'string' &&
              !FUNCTION_TYPES.has(candidate.type)
            ) {
              stack.push(candidate);
            }
          }
        }
      }
      return false;
    };

    const filteredInScope = (node: ESTree.Node): boolean => {
      const ancestors = sourceCode.getAncestors(node);
      const fn = ancestors.findLast((a) => FUNCTION_TYPES.has(a.type));
      const root = fn ?? sourceCode.ast;
      if (!fn) return containsFilterCall(root);
      // The function itself is not skipped, only the functions inside it.
      return containsFilterCall((fn as ESTree.Function).body);
    };

    const report = (node: ESTree.Node) => {
      if (!reported.has(node)) {
        reported.add(node);
        context.report({ node, message: MESSAGE });
      }
    };

    /** Classifies a reference to the matches table. */
    const checkReference = (node: Rule.Node) => {
      let outer: Rule.Node = node;
      // A reference is never the Program, so it always has a parent.
      while (WRAPPER_TYPES.has(outer.parent!.type)) {
        outer = outer.parent!;
      }
      const parent = outer.parent!;
      if (parent.type === 'MemberExpression' && parent.object === outer) {
        return;
      }
      if (parent.type === 'CallExpression' && parent.callee !== outer) {
        if (isDbExport(parent.callee, ...EXEMPT_CALLEES)) return;
        const callee = parent.callee;
        const method =
          callee.type === 'MemberExpression' &&
          callee.property.type === 'Identifier'
            ? callee.property.name
            : undefined;
        if (method !== undefined && WRITE_METHODS.has(method)) return;
        if (
          method !== undefined &&
          READ_METHODS.has(method) &&
          parent.arguments[0] === outer &&
          filteredInScope(parent)
        ) {
          return;
        }
      }
      report(node);
    };

    return {
      Program(program) {
        imports = dbImports(program);
      },
      Identifier(node) {
        if (!isDbExport(node, 'matches')) return;
        const parent = node.parent;
        if (
          parent.type === 'ImportSpecifier' ||
          (parent.type as string) === 'TSTypeQuery' ||
          (parent.type === 'MemberExpression' &&
            parent.property === node &&
            !parent.computed) ||
          (parent.type === 'Property' &&
            parent.key === node &&
            !parent.computed &&
            parent.value !== node)
        ) {
          return;
        }
        checkReference(node);
      },
      MemberExpression(node) {
        if (isDbExport(node, 'matches')) {
          checkReference(node);
          return;
        }
        // The relational API: <db>.query.matches
        if (
          !node.computed &&
          node.property.type === 'Identifier' &&
          node.property.name === 'matches' &&
          node.object.type === 'MemberExpression' &&
          !node.object.computed &&
          node.object.property.type === 'Identifier' &&
          node.object.property.name === 'query' &&
          !filteredInScope(node)
        ) {
          report(node);
        }
      },
    };
  },
};
