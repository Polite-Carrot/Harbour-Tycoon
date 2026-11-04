import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { appPlatform } from './platform';

/**
 * Whether the page is drawn under the status bar: always on iOS, and on
 * Android 15+ with a current WebView. Elsewhere Android paints the bar itself,
 * in the harbour's sky blue (android/app/src/main/res/values/styles.xml).
 */
function drawnUnderStatusBar(): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;visibility:hidden;padding-top:env(safe-area-inset-top)';
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top > 0;
}

/**
 * The apps' status bar icons: light over the black Polite Carrot intro, dark
 * over the harbour. Does in the Capacitor apps what <StatusBar> from
 * expo-status-bar does in an Expo build (it does nothing on the web).
 */
export function setStatusBarIcons(icons: 'light' | 'dark'): void {
  if (!appPlatform()) return;
  const light = icons === 'light' && drawnUnderStatusBar();
  // SystemBarsStyle names the background: Dark means light icons.
  void SystemBars.setStyle({ style: light ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
}
