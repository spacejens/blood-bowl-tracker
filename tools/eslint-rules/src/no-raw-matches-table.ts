import type { Rule, Scope } from 'eslint';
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
const FILTERS = new Set(['isPlayed', 'isUpcoming', 'isUnplayed']);

/** Helpers that take `matches` as an argument without reading it. */
const EXEMPT_CALLEES = new Set([...FILTERS, 'playedAtOf']);

const MESSAGE =
  'Read the matches table through isPlayed(matches), isUpcoming(matches) or isUnplayed(matches) from @blood-bowl-tracker/db in the same function: a match not played yet has no result, so a query without the filter counts it as played.';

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

/** What an identifier bound by an import from the db package refers to. */
type DbBinding = { kind: 'named'; exportName: string } | { kind: 'namespace' };

/** Whether the variable has a runtime value (not only a type declaration). */
function isValueVariable(variable: Scope.Variable): boolean {
  const flag = (variable as { isValueVariable?: boolean }).isValueVariable;
  return flag ?? variable.defs.length > 0;
}

/** The import binding `variable` was declared by, when it is one from the db package. */
function dbBindingOf(variable: Scope.Variable): DbBinding | undefined {
  const def = variable.defs[0] as
    | { type: string; node: ESTree.Node; parent?: ESTree.Node | null }
    | undefined;
  if (def?.type !== 'ImportBinding') return undefined;
  const declaration = def.parent;
  if (
    declaration?.type !== 'ImportDeclaration' ||
    declaration.source.value !== DB_PACKAGE
  ) {
    return undefined;
  }
  if (def.node.type === 'ImportNamespaceSpecifier') {
    return { kind: 'namespace' };
  }
  if (
    def.node.type === 'ImportSpecifier' &&
    def.node.imported.type === 'Identifier'
  ) {
    return { kind: 'named', exportName: def.node.imported.name };
  }
  return undefined;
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
 * unplayed matches. A match exists before it is played, and its
 * `winning_match_team_id` is NULL until then, which a query that forgets the
 * filter would count as a draw. Tracks `matches` imported from
 * `@blood-bowl-tracker/db`, by name, renamed or through a namespace import
 * (`db.matches`), resolving each identifier to its binding through scope
 * analysis so a parameter or local that shares a name is not mistaken for the
 * import, and reports every reference to it except:
 *
 * - a column access (`matches.id`);
 * - an argument to `isPlayed`/`isUpcoming`/`isUnplayed`/`playedAtOf`;
 * - the argument of `.insert`/`.update`/`.delete`;
 * - the table argument of `.from(matches)` / `.<x>Join(matches, …)` when the
 *   same function body (nested functions excluded) also calls
 *   `isPlayed(matches)`, `isUpcoming(matches)` or `isUnplayed(matches)`.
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
        'require isPlayed, isUpcoming or isUnplayed wherever the matches table is read',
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
    const reported = new Set<ESTree.Node>();

    /**
     * The db-package import binding an identifier resolves to through scope
     * analysis, so a parameter or local that merely shares the name is not
     * mistaken for it.
     */
    const bindingOf = (node: ESTree.Identifier): DbBinding | undefined => {
      let scope: Scope.Scope | null = sourceCode.getScope(node);
      while (scope) {
        const variable = scope.set.get(node.name);
        // Type-only declarations (type aliases, interfaces) share the scope
        // map but do not shadow a runtime value of the same name.
        if (variable && isValueVariable(variable)) {
          return dbBindingOf(variable);
        }
        scope = scope.upper;
      }
      return undefined;
    };

    /** `name` or `<namespace>.name` refers to the db package's export. */
    const isDbExport = (
      node: ESTree.Node | undefined,
      ...exportNames: string[]
    ): boolean => {
      if (node?.type === 'Identifier') {
        const binding = bindingOf(node);
        return (
          binding?.kind === 'named' && exportNames.includes(binding.exportName)
        );
      }
      return (
        node?.type === 'MemberExpression' &&
        !node.computed &&
        node.object.type === 'Identifier' &&
        bindingOf(node.object)?.kind === 'namespace' &&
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
      for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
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
      let parent = node.parent;
      while (parent && WRAPPER_TYPES.has(parent.type)) {
        outer = parent;
        parent = parent.parent;
      }
      // A reference is never the Program, so it always has a parent.
      if (!parent) return;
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
      Identifier(node) {
        if (!isDbExport(node, 'matches')) return;
        const parent = node.parent;
        if (
          parent.type === 'ImportSpecifier' ||
          (parent.type as string) === 'TSTypeQuery' ||
          // A type-only declaration or reference reuses the name without
          // reading the table.
          (parent.type as string) === 'TSTypeAliasDeclaration' ||
          (parent.type as string) === 'TSInterfaceDeclaration' ||
          (parent.type as string) === 'TSTypeReference' ||
          ((parent.type as string) === 'TSTypeParameter' &&
            (parent as unknown as { name: unknown }).name === node) ||
          ((parent.type as string) === 'TSQualifiedName' &&
            (parent as unknown as { right: unknown }).right === node) ||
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
