import { Injectable, OnModuleDestroy } from '@nestjs/common';

const MIN_DELAY_MS = 1000;
/** The longest delay `setTimeout` honours; a longer one fires at once. */
const MAX_DELAY_MS = 2 ** 31 - 1;

/**
 * The single one-shot timer for the next nomination stage check. Arming it
 * replaces whatever was armed, unless asked to keep an earlier one, and it does
 * not keep the process alive.
 */
@Injectable()
export class NominationStageTimerService implements OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  /** When the armed timer elapses; undefined with none armed. */
  private dueAt: number | undefined;
  private destroyed = false;

  arm(delayMs: number, onElapsed: () => void): void {
    this.clear();
    // A check still running during shutdown must not arm a new timer.
    if (this.destroyed) {
      return;
    }
    const delay = this.clamp(delayMs);
    this.dueAt = Date.now() + delay;
    this.timer = setTimeout(() => {
      this.dueAt = undefined;
      onElapsed();
    }, delay);
    this.timer.unref();
  }

  /** Arms like `arm`, but keeps an armed timer that elapses no later. */
  armIfSooner(delayMs: number, onElapsed: () => void): void {
    if (
      this.dueAt === undefined ||
      Date.now() + this.clamp(delayMs) < this.dueAt
    ) {
      this.arm(delayMs, onElapsed);
    }
  }

  clear(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.dueAt = undefined;
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    this.clear();
  }

  private clamp(delayMs: number): number {
    return Math.min(Math.max(delayMs, MIN_DELAY_MS), MAX_DELAY_MS);
  }
}
