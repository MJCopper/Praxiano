package com.squarebow.praxiano;

import android.content.pm.ActivityInfo;
import android.view.Window;
import android.view.WindowManager;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PraxianoWindow")
public class PraxianoWindowPlugin extends Plugin {
    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled"));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
            if (enabled) {
                window.addFlags(flag);
            } else {
                window.clearFlags(flag);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void setLandscape(PluginCall call) {
        boolean landscape = Boolean.TRUE.equals(call.getBoolean("enabled"));
        getActivity().runOnUiThread(() -> {
            int orientation = landscape ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
            if (getActivity().getRequestedOrientation() != orientation) {
                getActivity().setRequestedOrientation(orientation);
            }
            call.resolve();
        });
    }
}
