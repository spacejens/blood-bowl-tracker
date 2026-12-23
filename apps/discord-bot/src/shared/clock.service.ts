import { Injectable } from '@nestjs/common';

/**
 * The bot's source of the current time for anything that depends on the date
 * or instant, so that specs can stub a single collaborator rather than fake
 * timers everywhere (mirroring RandomSourceService's rationale for
 * randomness). The `/importtp` progress throttle, which only measures elapsed
 * time, reads `Date.now()` itself.
 */
@Injectable()
export class ClockService {
  /**
   * Returns the current wall-clock time.
   */
  now(): Date {
    return new Date();
  }
}
