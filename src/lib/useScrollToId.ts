"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

/**
 * Scrolls to an element by id once React has put it on the page.
 *
 * A deep link such as /glossary#merkin has to open something first (a letter,
 * an FAQ answer, the nearby workouts), and the target is not in the DOM until
 * that render commits. Call the returned function next to the state changes
 * that reveal the target: the scroll then runs in an effect after the commit
 * that contains them, so the element is always there.
 *
 * The earlier version scrolled on the next animation frame. On a slow phone
 * the frame arrived before the commit, nothing was found and the page stayed
 * at the top (6 loads of 8 on the live site at 8x CPU slowdown, 2026-12-28).
 */
export function useScrollToId(): (id: string) => void {
  const pending = useRef<string | null>(null);
  const [, rerender] = useReducer((count: number) => count + 1, 0);

  // No dependency list on purpose: this runs after every commit and does
  // nothing unless a scroll is waiting.
  useEffect(() => {
    const id = pending.current;
    if (!id) return;
    pending.current = null;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  });

  return useCallback((id: string) => {
    pending.current = id;
    // The target may already be showing, in which case the caller's state
    // changes render nothing. This makes sure a commit follows regardless.
    rerender();
  }, []);
}
