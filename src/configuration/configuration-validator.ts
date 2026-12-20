import type z from 'zod';
import {
  type Configuration,
  configurationSchema,
} from '../schema/configuration.js';
import { logger } from '../utils/logger.js';
import type {
  ConfigurationPath,
  ResolvedConfiguration,
} from './configuration-variable-resolver.js';

/**
 * Validates v2ca configuration against Zod schema for type safety and
 * correctness.
 *
 * Ensures all configuration values conform to expected types and constraints,
 * providing detailed error messages for any validation failures.
 */
export class ConfigurationValidator {
  /**
   * Validates configuration against the schema and returns the validated
   * result.
   *
   * Values that came from variables are text, so they are converted when the
   * schema expects a number or a boolean. Any other value must already have the
   * right type.
   *
   * @param resolved - Configuration to validate, with its variables resolved
   * @returns Validated and typed configuration object
   * @throws {Error} If validation fails, with detailed error information
   */
  validate({ config, variablePaths }: ResolvedConfiguration): Configuration {
    logger.info('Validating configuration...');

    let result = configurationSchema.safeParse(config);
    if (!result.success && variablePaths.length > 0) {
      result = configurationSchema.safeParse(
        convertVariables(config, variablePaths, result.error.issues)
      );
    }
    if (!result.success) {
      const errors = result.error.issues
        .map((e) => `${e.path.join('.')}:${e.message}`)
        .join(', ');

      logger.error(`Configuration validation failed: ${errors}`);

      throw new Error(`Configuration validation failed: ${errors}`);
    }

    logger.info('Configuration validated successfully');

    return result.data;
  }
}

/**
 * Converts the values that came from variables to the type the validation
 * issues report as expected. Values that can't be converted are kept as is.
 */
function convertVariables(
  config: unknown,
  variablePaths: ConfigurationPath[],
  issues: z.core.$ZodIssue[]
): unknown {
  const variables = new Set(variablePaths.map((path) => JSON.stringify(path)));
  const converted = structuredClone(config);

  for (const issue of issues) {
    const key = issue.path.at(-1);
    if (
      issue.code !== 'invalid_type' ||
      key === undefined ||
      !variables.has(JSON.stringify(issue.path))
    ) {
      continue;
    }

    const parent = issue.path
      .slice(0, -1)
      .reduce(
        (value, segment) => value[segment] as Record<PropertyKey, unknown>,
        converted as Record<PropertyKey, unknown>
      );

    parent[key] = convert(parent[key] as string, issue.expected);
  }

  return converted;
}

function convert(value: string, expected: string): string | number | boolean {
  if (expected === 'number') {
    const number = Number(value);
    return value.trim() !== '' && Number.isFinite(number) ? number : value;
  }
  if (expected === 'boolean' && (value === 'true' || value === 'false')) {
    return value === 'true';
  }
  return value;
}
