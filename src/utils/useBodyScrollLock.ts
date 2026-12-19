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
}

function releaseBodyScrollLock(): void {
  if (activeLockCount === 0) {
    return;
  }
  activeLockCount -= 1;
  if (activeLockCount > 0) {
    return;
  }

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
