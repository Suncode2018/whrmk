declare global {
  interface Window {
    __whrmkNumericScrollGuard?: boolean;
  }
}

/**
 * Prevent mouse-wheel scrolling from silently stepping focused <input type="number"> values
 * across pages and dynamically rendered modals, while preserving native page/modal scrolling.
 */
export function installNumericScrollGuard(): void {
  if (typeof window === 'undefined' || window.__whrmkNumericScrollGuard) return;
  window.__whrmkNumericScrollGuard = true;

  document.addEventListener(
    'wheel',
    (event) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement &&
        target.type === 'number' &&
        document.activeElement === target
      ) {
        target.blur();
      }
    },
    { capture: true, passive: true }
  );
}
