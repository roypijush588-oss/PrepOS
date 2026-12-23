package com.madhyamikfocus.app;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.madhyamikfocus.app.ai.GemmaRuntimePlugin;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(StudyAlarmPlugin.class);
        registerPlugin(GemmaRuntimePlugin.class);
        super.onCreate(savedInstanceState);
        applyDarkEdgeToEdgeSystemBars();
        AlarmNotificationHelper.ensureNotificationChannels(this);
    }

    @Override
    public void onResume() {
        super.onResume();
        applyDarkEdgeToEdgeSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyDarkEdgeToEdgeSystemBars();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyDarkEdgeToEdgeSystemBars() {
        Window window = getWindow();
        if (window == null) {
            return;
        }

        WindowCompat.setDecorFitsSystemWindows(window, false);

        int topBarColor = Color.parseColor("#08111F");
        int legacyNavBarColor = Color.parseColor("#070F1C");

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(topBarColor);

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? Color.TRANSPARENT : legacyNavBarColor
            );
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.show(WindowInsetsCompat.Type.systemBars());
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }
}
