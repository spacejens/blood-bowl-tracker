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

/** Local names the db package's exports are imported under, by export name. */
function dbImports(program: ESTree.Program): Map<string, Set<string>> {
  const locals = new Map<string, Set<string>>();
  for (const statement of program.body) {
    if (
      statement.type !== 'ImportDeclaration' ||
      statement.source.value !== DB_PACKAGE
    ) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (
        specifier.type !== 'ImportSpecifier' ||
        specifier.imported.type !== 'Identifier'
      ) {
        continue;
      }
      const names = locals.get(specifier.imported.name) ?? new Set<string>();
      names.add(specifier.local.name);
      locals.set(specifier.imported.name, names);
    }
  }
  return locals;
}

/**
 * Forbids reading the `matches` table without narrowing it to played or
 * upcoming matches. A match exists before it is played, and its
 * `winning_match_team_id` is NULL until then, which a query that forgets the
 * filter would count as a draw. Tracks the `matches` binding imported from
 * `@blood-bowl-tracker/db` and reports:
 *
 * - `.from(matches)` and `.<x>Join(matches, …)` whose nearest enclosing
 *   function (or the module, at top level) does not also call
 *   `isPlayed(matches)` or `isUpcoming(matches)`;
 * - `matches` passed as a direct argument to any other call (e.g. a generic
 *   `countRows(db, matches)`), except `isPlayed`/`isUpcoming`/`playedAtOf`
 *   and the writes `.insert`/`.update`/`.delete`.
 *
 * Files whose path ends with an entry of the `allow` option (the writer
 * services that own the table) are skipped. Test files are left out by the
 * file globs in `eslint.config.ts`, as fixtures insert matches directly.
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
    let matchesLocals = new Set<string>();
    let filterLocals = new Set<string>();
    let exemptLocals = new Set<string>();

    const isMatches = (node: ESTree.Node | undefined): boolean =>
      node?.type === 'Identifier' && matchesLocals.has(node.name);

    const isFilterCall = (node: ESTree.Node): boolean =>
      node.type === 'CallExpression' &&
      node.callee.type === 'Identifier' &&
      filterLocals.has(node.callee.name) &&
      isMatches(node.arguments[0]);

    const containsFilterCall = (root: ESTree.Node): boolean => {
      const stack: ESTree.Node[] = [root];
      while (stack.length > 0) {
        const node = stack.pop()!;
        if (isFilterCall(node)) return true;
        for (const key of sourceCode.visitorKeys[node.type] ?? []) {
          const child = (node as unknown as Record<string, unknown>)[key];
          const children = Array.isArray(child) ? child : [child];
          for (const c of children) {
            if (c && typeof (c as ESTree.Node).type === 'string') {
              stack.push(c as ESTree.Node);
            }
          }
        }
      }
      return false;
    };

    const enclosingScope = (node: ESTree.Node): ESTree.Node => {
      const ancestors = sourceCode.getAncestors(node);
      for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        if (FUNCTION_TYPES.has(ancestors[i].type)) {
          return ancestors[i];
        }
      }
      return sourceCode.ast;
    };

    return {
      Program(program) {
        const locals = dbImports(program);
        const pick = (...names: string[]) =>
          new Set(names.flatMap((name) => [...(locals.get(name) ?? [])]));
        matchesLocals = pick('matches');
        filterLocals = pick(...FILTERS);
        exemptLocals = pick(...EXEMPT_CALLEES);
      },
      CallExpression(node) {
        if (!node.arguments.some((arg) => isMatches(arg))) {
          return;
        }
        const { callee } = node;
        if (callee.type === 'Identifier' && exemptLocals.has(callee.name)) {
          return;
        }
        const method =
          callee.type === 'MemberExpression' &&
          callee.property.type === 'Identifier'
            ? callee.property.name
            : undefined;
        if (method !== undefined && WRITE_METHODS.has(method)) {
          return;
        }
        if (
          method !== undefined &&
          READ_METHODS.has(method) &&
          isMatches(node.arguments[0]) &&
          containsFilterCall(enclosingScope(node))
        ) {
          return;
        }
        context.report({ node, message: MESSAGE });
      },
    };
  },
};
