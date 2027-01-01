import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * The largest JSON body of an internal call. Express's default of 100 kB would refuse the news of a voting limited to many
 * elements (#1307): 500 ids of 128 characters, escaped by the backend to six bytes each, and once more in the result.
 */
export const MAX_JSON_BODY = '1mb';

export function applyHttpLimits(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: MAX_JSON_BODY });
}
