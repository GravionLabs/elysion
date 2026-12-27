import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from './auth/public.decorator.js';
import { BackendReadiness } from './readiness.js';

// Container health checks carry no token.
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly readiness: BackendReadiness) {}

  /** Liveness: static, so that an outage of a dependency restarts nothing. */
  @Get()
  check() {
    return { status: 'ok' };
  }

  /** Readiness: 503 while this service cannot serve. */
  @Get('ready')
  async ready() {
    if (!(await this.readiness.check())) {
      throw new ServiceUnavailableException({ status: 'unavailable' });
    }
    return { status: 'ok' };
  }
}
