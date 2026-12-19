import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { AnimationEvent } from 'react';

export type PresenceState = 'UNMOUNTED' | 'ENTERING' | 'OPEN' | 'EXITING';

export interface UseAnimatedPresenceOptions {
  isOpen: boolean;
  enterDurationMs: number;
  exitDurationMs: number;
  enterAnimationName?: string;
  exitAnimationName?: string;
  onExited?: () => void;
}

export interface AnimatedPresenceResult {
  state: PresenceState;
  isMounted: boolean;
  handleAnimationEnd: (event: AnimationEvent<HTMLElement>) => void;
}

const FALLBACK_BUFFER_MS = 80;
const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function prefersReducedMotion(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Pure presentation lifecycle hook for CSS-driven enter/exit presence.
 * Manages UNMOUNTED -> ENTERING -> OPEN -> EXITING -> UNMOUNTED cleanly across
 * rapid open/close interruptions, React StrictMode, and prefers-reduced-motion.
 */
export function useAnimatedPresence({
  isOpen,
  enterDurationMs,
  exitDurationMs,
  enterAnimationName,
  exitAnimationName,
  onExited,
}: UseAnimatedPresenceOptions): AnimatedPresenceResult {
  const [state, setState] = useState<PresenceState>(() => {
    if (!isOpen) {
      return 'UNMOUNTED';
    }
    return prefersReducedMotion() ? 'OPEN' : 'ENTERING';
  });

  const stateRef = useRef<PresenceState>(state);
  stateRef.current = state;

  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  const tokenRef = useRef(0);
  const lastNotifiedExitTokenRef = useRef(-1);

  const notifyExitedOnce = useCallback((exitToken: number) => {
    if (lastNotifiedExitTokenRef.current === exitToken) {
      return;
    }
    lastNotifiedExitTokenRef.current = exitToken;
    onExitedRef.current?.();
  }, []);

  // Synchronous pre-paint transition eliminates first-frame layout/position flash
  useIsomorphicLayoutEffect(() => {
    const current = stateRef.current;

    if (isOpen) {
      if (current === 'UNMOUNTED' || current === 'EXITING') {
        tokenRef.current += 1;
        setState(prefersReducedMotion() ? 'OPEN' : 'ENTERING');
      }
      return;
    }

    if (current === 'ENTERING' || current === 'OPEN') {
      const exitToken = ++tokenRef.current;
      if (prefersReducedMotion()) {
        setState('UNMOUNTED');
        notifyExitedOnce(exitToken);
      } else {
        setState('EXITING');
      }
    }
  }, [isOpen, notifyExitedOnce]);

  useEffect(() => {
    if (state !== 'ENTERING' && state !== 'EXITING') {
      return;
    }

    const activeToken = tokenRef.current;

    if (prefersReducedMotion()) {
      if (state === 'ENTERING') {
        tokenRef.current += 1;
        setState('OPEN');
      } else {
        tokenRef.current += 1;
        setState('UNMOUNTED');
        notifyExitedOnce(activeToken);
      }
      return;
    }

    const timeoutMs =
      (state === 'ENTERING' ? enterDurationMs : exitDurationMs) +
      FALLBACK_BUFFER_MS;

    const timerId = window.setTimeout(() => {
      if (tokenRef.current !== activeToken) {
        return;
      }
      if (stateRef.current === 'ENTERING') {
        tokenRef.current += 1;
        setState('OPEN');
      } else if (stateRef.current === 'EXITING') {
        tokenRef.current += 1;
        setState('UNMOUNTED');
        notifyExitedOnce(activeToken);
      }
    }, timeoutMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [state, enterDurationMs, exitDurationMs, notifyExitedOnce]);

  const handleAnimationEnd = useCallback(
    (event: AnimationEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) {
        return;
      }

      const current = stateRef.current;
      if (current === 'ENTERING') {
        if (
          enterAnimationName !== undefined &&
          event.animationName !== enterAnimationName
        ) {
          return;
        }
        tokenRef.current += 1;
        setState('OPEN');
      } else if (current === 'EXITING') {
        if (
          exitAnimationName !== undefined &&
          event.animationName !== exitAnimationName
        ) {
          return;
        }
        const exitToken = tokenRef.current;
        tokenRef.current += 1;
        setState('UNMOUNTED');
        notifyExitedOnce(exitToken);
      }
    },
    [enterAnimationName, exitAnimationName, notifyExitedOnce],
  );

  return {
    state,
    isMounted: state !== 'UNMOUNTED',
    handleAnimationEnd,
  };
}
