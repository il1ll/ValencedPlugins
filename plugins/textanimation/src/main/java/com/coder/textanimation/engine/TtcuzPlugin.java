package com.coder.textanimation.engine;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;

import java.util.ArrayList;
import java.util.List;

public abstract class TtcuzPlugin {

    public static final String PREFS = "com.coder.textanimation";
    public static final int ACCENT = 0xFF5865F2;

    private final Api api = new Api(this);

    public Api ttcuz() {
        return api;
    }

    public void onStart() {}

    public void onStop() {}

    public void onActivityDestroyed(Activity activity) {}

    public void onPreferenceChanged(String scope, String key) {}

    public void onScreen(Activity activity, ViewGroup content) {}

    public void onActivityResumed(Activity activity) {}

    public void onView(View view) {}

    public static Context application() {
        try {
            Class<?> thread = Class.forName("android.app.ActivityThread");
            return (Context) thread.getMethod("currentApplication").invoke(null);
        } catch (Throwable error) {
            return null;
        }
    }

    public static SharedPreferences store() {
        Context context = application();
        return context == null ? null : context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static final class Api {
        private final TtcuzPlugin plugin;
        private SharedPreferences prefs;
        private final Handler main = new Handler(Looper.getMainLooper());
        private SharedPreferences.OnSharedPreferenceChangeListener listener;

        Api(TtcuzPlugin plugin) {
            this.plugin = plugin;
        }

        public SharedPreferences prefs() {
            if (prefs == null) {
                prefs = store();
                if (prefs == null) return null;
                listener = (p, key) -> main.post(() -> {
                    try { plugin.onPreferenceChanged("plugin", key); } catch (Throwable ignored) {}
                });
                prefs.registerOnSharedPreferenceChangeListener(listener);
            }
            return prefs;
        }

        public void release() {
            if (prefs != null && listener != null) prefs.unregisterOnSharedPreferenceChangeListener(listener);
            listener = null;
            prefs = null;
        }

        public int accent() {
            SharedPreferences p = prefs();
            return p == null ? ACCENT : p.getInt("accent_color", ACCENT);
        }

        public int dp(float value) {
            Context context = application();
            float density = context == null ? 2.75f : context.getResources().getDisplayMetrics().density;
            return Math.round(value * density);
        }

        public void log(String line) {
            android.util.Log.w("TextAnimation", line);
        }

        public void later(Runnable action, long delay) {
            main.postDelayed(action, delay);
        }

        public <T> List<T> views(View root, Class<T> type) {
            List<T> out = new ArrayList<T>();
            collect(root, type, out);
            return out;
        }

        private static <T> void collect(View view, Class<T> type, List<T> out) {
            if (view == null) return;
            if (type.isInstance(view)) out.add(type.cast(view));
            if (view instanceof ViewGroup) {
                ViewGroup group = (ViewGroup) view;
                for (int i = 0; i < group.getChildCount(); i++) collect(group.getChildAt(i), type, out);
            }
        }
    }
}
