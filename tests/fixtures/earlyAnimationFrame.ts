import type { Page } from "@playwright/test";

/**
 * Makes an animation frame run before React has rendered a pending state
 * change, which is the order a slow phone or a busy CI machine produces.
 *
 * A deep link opens something first (a glossary letter, an FAQ answer, the
 * nearby workouts) and then scrolls to it. A scroll timed off the next frame
 * finds nothing when the frame wins that race, and the page stays at the top.
 * Measured on the live site at 8x CPU slowdown on 2026-12-28: the frame ran
 * about 25 ms before the term was on the page in 6 loads of 8.
 *
 * Here the frame callback runs the moment it is requested, so the frame wins
 * on every run instead of on some. (Running it in a microtask is not enough:
 * React's scheduler renders the update inside the same task on a fast
 * machine, before any microtask gets a turn.)
 *
 * A callback that asks for another frame while it runs gets a real one, so a
 * page that loops on frames cannot spin.
 */
export async function paintBeforeReactRenders(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = window.requestAnimationFrame.bind(window);
    let insideEarlyCallback = false;
    window.requestAnimationFrame = (callback) => {
      if (insideEarlyCallback) return real(callback);
      insideEarlyCallback = true;
      try {
        callback(performance.now());
      } finally {
        insideEarlyCallback = false;
      }
      return 0;
    };
  });
}
