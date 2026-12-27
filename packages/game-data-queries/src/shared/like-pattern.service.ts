import { Injectable } from '@nestjs/common';

/**
 * Escapes Postgres LIKE/ILIKE metacharacters (`%`, `_`) and the default
 * escape character (`\`) so a user-supplied prefix is matched literally
 * rather than interpreted as a wildcard pattern. The backslash must be
 * escaped first so escaping `%`/`_` afterwards doesn't double-escape it.
 */
@Injectable()
export class LikePatternService {
  escape(value: string): string {
    return value
      .replace(/\\/gv, '\\\\')
      .replace(/%/gv, '\\%')
      .replace(/_/gv, '\\_');
  }
}
