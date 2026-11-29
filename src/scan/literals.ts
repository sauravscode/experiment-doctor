import ts from 'typescript';

/**
 * Unwrap the transparent expression wrappers that a TypeScript author may put
 * around a literal without changing its runtime value: parentheses, `as`
 * assertions, `satisfies` expressions and angle-bracket type assertions.
 */
function unwrap(expr: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(expr) ||
    ts.isAsExpression(expr) ||
    ts.isSatisfiesExpression(expr) ||
    ts.isTypeAssertionExpression(expr)
  ) {
    expr = expr.expression;
  }
  return expr;
}

/**
 * Collect the same-file, top-level `const` declarations that are initialised
 * with a string or no-substitution-template literal. `let` and `var` bindings
 * are deliberately NOT resolved, and neither are nested declarations.
 *
 * The returned map is keyed by identifier text. Imported constants, function
 * parameters and everything else simply never appear in the map.
 */
export function topLevelConsts(sf: ts.SourceFile): Map<string, string> {
  const consts = new Map<string, string>();
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) {
        continue;
      }
      const initializer = unwrap(declaration.initializer);
      if (ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer)) {
        consts.set(declaration.name.text, initializer.text);
      }
    }
  }
  return consts;
}

/**
 * Resolve an expression to a statically-known string, or null when it is
 * dynamic. Literals and same-file top-level const identifiers resolve;
 * substitution templates, unknown identifiers, parameters, property accesses,
 * calls and concatenations do not.
 */
export function resolveString(
  expr: ts.Expression | undefined,
  consts: Map<string, string>,
): string | null {
  if (expr === undefined) {
    return null;
  }
  const value = unwrap(expr);
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
    return value.text;
  }
  if (ts.isIdentifier(value)) {
    return consts.get(value.text) ?? null;
  }
  return null;
}
