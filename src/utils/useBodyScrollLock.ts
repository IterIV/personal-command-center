import { useEffect, useLayoutEffect } from 'react';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

let activeLockCount = 0;
let savedScrollY = 0;
let prevHtmlOverflow = '';
let prevBodyOverflow = '';
let prevBodyPosition = '';
let prevBodyTop = '';
let prevBodyLeft = '';
let prevBodyRight = '';
let prevBodyWidth = '';
let prevBodyTouchAction = '';
let detachViewportTracking: (() => void) | null = null;

/**
 * F08-03: iPad keyboard + dynamic viewport. While any modal/drawer is open, mirror the
 * VISUAL viewport (the part of the page not covered by the on-screen keyboard) into
 * `--pcc-vvh` / `--pcc-vv-top`, which `.pcc-vv-backdrop` / `.pcc-vv-panel` consume. The
 * header and footer stay on screen and only the body scrolls. A focused field is also
 * scrolled into view inside its own scroll container (never the locked page).
 */
function attachViewportTracking(): () => void {
  const root = document.documentElement;
  const vv = window.visualViewport;

  const apply = () => {
    const height = vv?.height ?? window.innerHeight;
    const top = vv?.offsetTop ?? 0;
    root.style.setProperty('--pcc-vvh', `${Math.round(height)}px`);
    root.style.setProperty('--pcc-vv-top', `${Math.round(top)}px`);
  };

  let focusTimer: number | undefined;
  const revealFocused = () => {
    window.clearTimeout(focusTimer);
    // Wait for the keyboard animation to settle before measuring.
    focusTimer = window.setTimeout(() => {
      const el = document.activeElement;
      if (
        el instanceof HTMLElement &&
        el.matches('input, textarea, select, [contenteditable="true"]')
      ) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
    }, 250);
  };

  apply();
  vv?.addEventListener('resize', apply);
  vv?.addEventListener('scroll', apply);
  window.addEventListener('orientationchange', apply);
  document.addEventListener('focusin', revealFocused);
  vv?.addEventListener('resize', revealFocused);

  return () => {
    window.clearTimeout(focusTimer);
    vv?.removeEventListener('resize', apply);
    vv?.removeEventListener('scroll', apply);
    window.removeEventListener('orientationchange', apply);
    document.removeEventListener('focusin', revealFocused);
    vv?.removeEventListener('resize', revealFocused);
    root.style.removeProperty('--pcc-vvh');
    root.style.removeProperty('--pcc-vv-top');
  };
}

function acquireBodyScrollLock(): void {
  activeLockCount += 1;
  if (activeLockCount > 1) {
    return;
  }

  savedScrollY = window.scrollY;
  const htmlStyle = document.documentElement.style;
  const bodyStyle = document.body.style;

  prevHtmlOverflow = htmlStyle.overflow;
  prevBodyOverflow = bodyStyle.overflow;
  prevBodyPosition = bodyStyle.position;
  prevBodyTop = bodyStyle.top;
  prevBodyLeft = bodyStyle.left;
  prevBodyRight = bodyStyle.right;
  prevBodyWidth = bodyStyle.width;
  prevBodyTouchAction = bodyStyle.touchAction;

  htmlStyle.overflow = 'hidden';
  bodyStyle.overflow = 'hidden';
  bodyStyle.position = 'fixed';
  bodyStyle.top = `-${savedScrollY}px`;
  bodyStyle.left = '0';
  bodyStyle.right = '0';
  bodyStyle.width = '100%';
  bodyStyle.touchAction = 'none';

  detachViewportTracking = attachViewportTracking();
}

function releaseBodyScrollLock(): void {
  if (activeLockCount === 0) {
    return;
  }
  activeLockCount -= 1;
  if (activeLockCount > 0) {
    return;
  }

  detachViewportTracking?.();
  detachViewportTracking = null;

  const htmlStyle = document.documentElement.style;
  const bodyStyle = document.body.style;

  htmlStyle.overflow = prevHtmlOverflow;
  bodyStyle.overflow = prevBodyOverflow;
  bodyStyle.position = prevBodyPosition;
  bodyStyle.top = prevBodyTop;
  bodyStyle.left = prevBodyLeft;
  bodyStyle.right = prevBodyRight;
  bodyStyle.width = prevBodyWidth;
  bodyStyle.touchAction = prevBodyTouchAction;

  window.scrollTo(0, savedScrollY);
}

/**
 * Reference-counted iPadOS Safari-safe background scroll lock.
 * Prevents background page scrolling when interacting with modal/drawer overlays.
 */
export function useBodyScrollLock(isLocked = true): void {
  useIsomorphicLayoutEffect(() => {
    if (!isLocked) {
      return;
    }
    acquireBodyScrollLock();
    return () => {
      releaseBodyScrollLock();
    };
  }, [isLocked]);
}
