import { Injectable, OnModuleDestroy } from '@nestjs/common';

const MIN_DELAY_MS = 1000;
/** The longest delay `setTimeout` honours; a longer one fires at once. */
const MAX_DELAY_MS = 2 ** 31 - 1;

/**
 * The single one-shot timer for the next nomination stage check. Arming it
 * replaces whatever was armed, and it does not keep the process alive.
 */
@Injectable()
export class NominationStageTimerService implements OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private destroyed = false;

  arm(delayMs: number, onElapsed: () => void): void {
    this.clear();
    // A check still running during shutdown must not arm a new timer.
    if (this.destroyed) {
      return;
    }
    this.timer = setTimeout(
      onElapsed,
      Math.min(Math.max(delayMs, MIN_DELAY_MS), MAX_DELAY_MS),
    );
    this.timer.unref();
  }

  clear(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    this.clear();
  }
}
