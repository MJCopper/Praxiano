package com.squarebow.praxiano;

import android.content.Intent;
import android.net.Uri;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import com.getcapacitor.BridgeWebChromeClient;
import android.os.Bundle;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PraxianoMidiPlugin.class);
        registerPlugin(PraxianoFilesPlugin.class);
        registerPlugin(PraxianoPracticeDbPlugin.class);
        registerPlugin(PraxianoWindowPlugin.class);
        super.onCreate(savedInstanceState);
        // MIDI input and Wait cues do not reset Android's touch inactivity timer.
        // Android stops honouring this flag when the window is no longer visible.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (getBridge() != null) {
            getBridge().getWebView().setHapticFeedbackEnabled(false);
            getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(PermissionRequest request) {
                    Uri origin = request.getOrigin();
                    if (!"https".equals(origin.getScheme()) || !"localhost".equals(origin.getHost())
                            || (origin.getPort() != -1 && origin.getPort() != 443)) {
                        request.deny();
                        return;
                    }
                    super.onPermissionRequest(request);
                }
            });
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.hide(WindowInsetsCompat.Type.systemBars());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (savedInstanceState == null) PraxianoFilesPlugin.handleIntent(this, getIntent());
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
                .hide(WindowInsetsCompat.Type.systemBars());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        PraxianoFilesPlugin.handleIntent(this, intent);
    }
}
