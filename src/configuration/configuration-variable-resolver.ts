/**
 * Location of a value inside the configuration, from the root.
 */
export type ConfigurationPath = readonly PropertyKey[];

/**
 * Configuration whose variable references have been replaced.
 */
export interface ResolvedConfiguration {
  /**
   * Copy of the configuration with all the references replaced
   */
  config: unknown;
  /**
   * Locations of the values that contained at least one reference. Variables
   * are always text, so these may need converting to the type the schema
   * expects.
   */
  variablePaths: ConfigurationPath[];
}

/**
 * Matches, in order: an escaped reference (`$${`), a reference (`${...}`) and
 * an unterminated reference (`${`).
 */
const REFERENCE_PATTERN = /\$\$\{|\$\{([^}]*)\}|\$\{/g;

/**
 * Matches the contents of a reference: `NAME` or `NAME:-default`.
 */
const EXPRESSION_PATTERN = /^([A-Za-z_][A-Za-z0-9_]*)(?::-([\s\S]*))?$/;

/**
 * Replaces references to environment variables in configuration values.
 *
 * Supported syntax, inside any string value:
 * - `${NAME}` - value of `NAME`, failing if it is not set
 * - `${NAME:-default}` - value of `NAME`, or `default` if unset or empty
 * - `$${` - a literal `${`
 *
 * Works on the parsed configuration rather than on the file's text, so values
 * never need escaping for YAML or JSON. Replaced values are not searched for
 * further references.
 */
export class ConfigurationVariableResolver {
  /**
   * Creates a new variable resolver.
   * @param variables - Variables available to the configuration
   */
  constructor(
    private readonly variables: Readonly<
      Record<string, string | undefined>
    > = process.env
  ) {}

  /**
   * Replaces all the variable references in the configuration.
   *
   * @param config - Parsed configuration, which is left untouched
   * @returns The resolved configuration
   * @throws {Error} If any reference is malformed or its variable is not set,
   * listing all the problems found
   */
  resolve(config: unknown): ResolvedConfiguration {
    const variablePaths: ConfigurationPath[] = [];
    const errors: string[] = [];

    const visit = (value: unknown, path: ConfigurationPath): unknown => {
      if (typeof value === 'string') {
        return this.resolveString(value, path, variablePaths, errors);
      }
      if (Array.isArray(value)) {
        return value.map((item, index) => visit(item, [...path, index]));
      }
      if (isPlainObject(value)) {
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            key,
            visit(item, [...path, key]),
          ])
        );
      }
      return value;
    };

    const resolved = visit(config, []);

    if (errors.length > 0) {
      throw new Error(
        `Configuration variables resolution failed: ${errors.join(', ')}`
      );
    }

    return { config: resolved, variablePaths };
  }

  private resolveString(
    value: string,
    path: ConfigurationPath,
    variablePaths: ConfigurationPath[],
    errors: string[]
  ): string {
    let hasReference = false;

    const resolved = value.replace(
      REFERENCE_PATTERN,
      (match: string, expression: string | undefined) => {
        if (match === '$${') {
          return '${';
        }

        // The value is left out of the errors as it may hold a secret
        const parsed = EXPRESSION_PATTERN.exec(expression ?? '');
        if (!parsed) {
          errors.push(
            `${path.join('.')}:invalid variable reference, expected ` +
              '${NAME} or ${NAME:-default} (use $${ for a literal ${)'
          );
          return match;
        }

        const name = parsed[1];
        const defaultValue = parsed[2] as string | undefined;
        const variable = this.variables[name];

        hasReference = true;

        if (defaultValue !== undefined) {
          return variable || defaultValue;
        }
        if (variable === undefined) {
          errors.push(`${path.join('.')}:variable ${name} is not set`);
          return match;
        }
        return variable;
      }
    );

    if (hasReference) {
      variablePaths.push(path);
    }

    return resolved;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
