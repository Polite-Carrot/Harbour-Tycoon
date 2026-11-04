package com.politecarrot.harbourtycoon;

import android.os.Bundle;
import android.view.ActionMode;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

/**
 * Samsung's One UI WebView ignores CSS user-select: none and web-side
 * preventDefault on selectstart when a button is long-pressed, so the
 * OS-level text selection UI still fires and paints the button blue, and
 * Android WebView scales every font by the system font-size setting. These
 * native overrides fix both at the only layer that respects them.
 *
 * Unlike Color Sort, this does not pad the WebView for the system bars on
 * Android 15+: Capacitor 8's SystemBars plugin already handles edge-to-edge,
 * passing the insets to the page (it declares viewport-fit=cover, see
 * scripts/sync-web.mjs) where the SafeAreaView keeps the game clear of them.
 */
public class MainActivity extends BridgeActivity {

    // The game's text is sized in px for a layout that fits a phone exactly,
    // so the system font scale would deform it rather than enlarge it. Pinned
    // at 100%: the size the game was designed at, and what iOS shows.
    private static final int TEXT_ZOOM_PERCENT = 100;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // App-local plugins must be registered before the bridge starts.
        registerPlugin(NotificationSettingsPlugin.class);
        super.onCreate(savedInstanceState);

        WebView webView = getBridge().getWebView();
        if (webView == null) return;

        webView.getSettings().setTextZoom(TEXT_ZOOM_PERCENT);

        // No long-press text selection or context menu.
        webView.setLongClickable(false);
        webView.setHapticFeedbackEnabled(false);
        webView.setOnLongClickListener(v -> true);
        webView.setOnCreateContextMenuListener((menu, v, info) -> menu.clear());
    }

    /**
     * Second layer of defence against the copy/paste ActionMode floating menu
     * that some WebView builds raise on double-tap even when long-press is
     * disabled.
     */
    @Override
    public ActionMode onWindowStartingActionMode(ActionMode.Callback callback, int type) {
        if (type == ActionMode.TYPE_FLOATING) return null;
        return super.onWindowStartingActionMode(callback, type);
    }

    @Override
    public ActionMode onWindowStartingActionMode(ActionMode.Callback callback) {
        return null;
    }
}
