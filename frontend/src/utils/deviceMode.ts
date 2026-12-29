export type DeviceMode = 'desktop' | 'eob';

const PDA_UA_RE =
  /(Zebra|TC2[0-9]|TC5[0-9]|TC7[0-9]|MC3[0-9]|Honeywell|EDA5|CT4[0-9]|Urovo|DT40|DT50|Chainway|Newland|Sunmi|CipherLab|Datalogic|Unitech|PointMobile|Handheld)/i;

export function detectDeviceMode(): DeviceMode {
  if (typeof window === 'undefined') return 'desktop';
  const ua = window.navigator.userAgent || '';
  if (PDA_UA_RE.test(ua)) return 'eob';

  const hasCoarsePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  const hasTouch = hasCoarsePointer || (window.navigator.maxTouchPoints || 0) > 0;
  const shortestSide = Math.min(window.screen.width || 9999, window.screen.height || 9999);
  const isCompactMobile =
    window.innerWidth <= 767 && /Android|iPhone|iPod|Mobile/i.test(ua);

  if (hasTouch && (shortestSide <= 600 || isCompactMobile)) {
    return 'eob';
  }
  return 'desktop';
}

export function isSafeInternalPath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  if (!path.startsWith('/')) return false;
  if (path.startsWith('//')) return false;
  if (path.includes('\\')) return false;
  if (/^\/login(\?|$|#)/i.test(path)) return false;
  return true;
}

export function resolvePostLoginPath(opts: {
  from?: unknown;
  deviceMode: DeviceMode;
  firstAllowedPath: string;
  canReceive: boolean;
}): string {
  if (opts.deviceMode === 'eob') {
    if (isSafeInternalPath(opts.from) && opts.from.startsWith('/pda')) {
      return opts.from;
    }
    return opts.canReceive ? '/pda' : opts.firstAllowedPath || '/';
  }
  if (isSafeInternalPath(opts.from)) {
    return opts.from;
  }
  return opts.firstAllowedPath || '/';
}
