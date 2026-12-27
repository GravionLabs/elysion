import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { BackendReadiness } from './readiness.js';

/** For container and Kubernetes probes: the process is up and serving HTTP. Not routed at the edge. */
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
