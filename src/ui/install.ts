// "Add to Home Screen" on iPhones and iPads: iOS never offers it by itself (Android's Chrome
// does), so the app shows how, once, in the browsers that can do it.

export interface Device {
  ua: string;
  /** navigator.maxTouchPoints: an iPad says it is a Mac, but a Mac has no touch screen. */
  touchPoints: number;
  /** Already opened from the home screen. */
  standalone: boolean;
}

/** An iOS browser that can add to the home screen (not an app's built-in browser), not yet added. */
export function canAddToHomeScreen(d: Device): boolean {
  if (d.standalone) return false;
  const ios = /iPhone|iPad|iPod/.test(d.ua) || (/Macintosh/.test(d.ua) && d.touchPoints > 1);
  if (!ios) return false;
  // Messenger, Facebook, Instagram, Line, … have no share sheet entry for it.
  return !/FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\//.test(d.ua);
}

export function thisDevice(): Device {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    ua: nav.userAgent,
    touchPoints: nav.maxTouchPoints ?? 0,
    standalone: nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true,
  };
}
