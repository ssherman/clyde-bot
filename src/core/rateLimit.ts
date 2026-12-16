export interface RateLimiter {
  /** Counts one action by the user. Returns 0 if allowed, otherwise the milliseconds to wait. */
  take(userId: string): number;
}

/**
 * Allows each user `max` actions in any `windowMs`, so a short burst is fine and a flood is not.
 * Refused actions are not counted. A `max` of 0 turns the limit off.
 */
export function createRateLimiter(options: {
  max: number;
  windowMs: number;
  now?: () => number;
}): RateLimiter {
  const { max, windowMs, now = Date.now } = options;
  const actions = new Map<string, number[]>();

  return {
    take(userId) {
      if (max === 0) return 0;
      const time = now();
      // Drops users with nothing left in the window, so the map holds only recent ones.
      for (const [id, times] of actions) {
        const recent = times.filter((t) => t > time - windowMs);
        if (recent.length > 0) actions.set(id, recent);
        else actions.delete(id);
      }
      const mine = actions.get(userId) ?? [];
      const oldest = mine[0];
      if (oldest !== undefined && mine.length >= max) return oldest + windowMs - time;
      actions.set(userId, [...mine, time]);
      return 0;
    },
  };
}

export function rateLimitMessage(waitMs: number): string {
  const seconds = Math.ceil(waitMs / 1000);
  return `You're doing that too fast. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`;
}
