import { mqttProviderSchema } from './mqtt-configuration.js';
import { restProviderSchema } from './rest-configuration.js';
import { actuatorSchema } from './common-configuration.js';
import z from 'zod';

export const configurationSchema = z.discriminatedUnion('provider', [
  restProviderSchema
    .extend({ actuator: actuatorSchema })
    .superRefine(({ actuator, properties }, context) => {
      // Both servers listen on all interfaces, so they can't share a port.
      if (actuator.port === properties.port) {
        context.addIssue({
          code: 'custom',
          path: ['actuator', 'port'],
          message: `must differ from properties.port (${properties.port})`,
        });
      }
    }),
  mqttProviderSchema.extend({ actuator: actuatorSchema }),
]);

export type Configuration = z.infer<typeof configurationSchema>;

export type EnergyType = 'grid' | 'solar';
