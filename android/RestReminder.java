package cn.training.journal;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.UUID;

/** One device-local timer, independent of WebView, network and activity lifetime. */
public final class RestReminder extends BroadcastReceiver {
    static final String CHANNEL = "rest_finished_v1";
    static final String OPEN = "cn.training.journal.RETURN_REST";
    private static final int NOTICE = 401;
    private static final int COUNTDOWN = 402;
    private static final String TIMER_CHANNEL = "rest_countdown_v1";
    private static final long MAX_LATE_MS = 120000;
    private static final Handler handler = new Handler(Looper.getMainLooper());
    private static Runnable callback;

    private static SharedPreferences state(Context c) {
        return c.getSharedPreferences("rest_timer", Context.MODE_PRIVATE);
    }
    static boolean exact(Context c) {
        return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }
    static void createChannel(Context c) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "组间休息提醒", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("每组休息结束时在屏幕顶部提示，点按返回训练");
        channel.enableVibration(true);
        c.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        NotificationChannel active = new NotificationChannel(TIMER_CHANNEL, "组间休息倒计时", NotificationManager.IMPORTANCE_LOW);
        active.setDescription("在通知栏显示剩余时间，点按回到训练");
        active.setSound(null, null);
        active.enableVibration(false);
        c.getSystemService(NotificationManager.class).createNotificationChannel(active);
    }
    static String status(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
        if (!nm.areNotificationsEnabled()) return "off";
        if (ch == null || ch.getImportance() < NotificationManager.IMPORTANCE_HIGH) return "channel";
        return exact(c) ? "ready" : "approx";
    }
    private static PendingIntent alarmIntent(Context c, String token) {
        Intent intent = new Intent(c, RestReminder.class).setData(Uri.parse("journalalarm://rest/" + token));
        return PendingIntent.getBroadcast(c, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }
    private static void clearTimer(Context c) {
        c.getSystemService(NotificationManager.class).cancel(COUNTDOWN);
        if (callback != null) handler.removeCallbacks(callback);
        callback = null;
        SharedPreferences p = state(c);
        String token = p.getString("token", null);
        if (token == null) return;
        p.edit().clear().commit();
        c.getSystemService(AlarmManager.class).cancel(alarmIntent(c, token));
    }
    static synchronized void cancel(Context c) {
        clearTimer(c);
        c.getSystemService(NotificationManager.class).cancel(NOTICE);
    }
    static synchronized boolean test(Context c) {
        if (state(c).getLong("due", 0) > SystemClock.elapsedRealtime()) return false;
        schedule(c, System.currentTimeMillis() + 8000, "", 0);
        return true;
    }
    static synchronized void schedule(Context context, long end, String exercise, int group) {
        Context c = context.getApplicationContext();
        long delay = end - System.currentTimeMillis();
        if (delay > 3600000 || delay < -1000 || group < 0 || group > 60 || exercise == null) return;
        cancel(c);
        String token = UUID.randomUUID().toString();
        long due = SystemClock.elapsedRealtime() + Math.max(0, delay);
        state(c).edit().putString("token", token).putLong("due", due)
            .putString("exercise", exercise.substring(0, Math.min(90, exercise.length())))
            .putInt("group", group).commit();
        arm(c, token, due);
    }
    // On return from system settings, upgrade an inexact alarm without resetting the rest.
    static synchronized void refresh(Context context) {
        Context c = context.getApplicationContext();
        SharedPreferences p = state(c);
        String token = p.getString("token", null);
        if (token == null) return;
        long due = p.getLong("due", 0);
        if (due <= SystemClock.elapsedRealtime()) fire(c, token);
        else if (due - SystemClock.elapsedRealtime() > 3600000) clearTimer(c);
        else arm(c, token, due);
    }
    private static PendingIntent openTraining(Context c) {
        Intent open = new Intent(c, JournalActivity.class).setAction(OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, NOTICE, open, PendingIntent.FLAG_IMMUTABLE);
    }
    private static void showCountdown(Context c, long due) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        long remaining = due - SystemClock.elapsedRealtime();
        if (remaining <= 0 || !nm.areNotificationsEnabled()) return;
        SharedPreferences p = state(c);
        int group = p.getInt("group", 0);
        String label = group == 0 ? "测试提醒" : p.getString("exercise", "") + " · 第 " + group + " 组";
        // System UI ticks this clock even when WebView and the app process are suspended.
        Notification n = new Notification.Builder(c, TIMER_CHANNEL)
            .setSmallIcon(R.drawable.ic_rest).setContentTitle("组间休息 · 剩余时间")
            .setContentText(label).setCategory(Notification.CATEGORY_STOPWATCH)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(openTraining(c))
            .setWhen(System.currentTimeMillis() + remaining).setShowWhen(true)
            .setUsesChronometer(true).setChronometerCountDown(true)
            .setOnlyAlertOnce(true).setOngoing(true).setTimeoutAfter(remaining).build();
        try { nm.notify(COUNTDOWN, n); } catch (SecurityException revoked) { /* Permission changed. */ }
    }
    private static void arm(Context c, String token, long due) {
        showCountdown(c, due);
        AlarmManager manager = c.getSystemService(AlarmManager.class);
        PendingIntent pi = alarmIntent(c, token);
        // Also cover an awake phone when exact-alarm access is disabled or idle alarms are throttled.
        if (callback != null) handler.removeCallbacks(callback);
        callback = () -> fire(c, token);
        handler.postDelayed(callback, Math.max(0, due - SystemClock.elapsedRealtime()));
        if (exact(c)) {
            try {
                manager.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, due, pi);
                return;
            } catch (SecurityException revoked) { /* Access changed while scheduling. */ }
        }
        manager.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, due, pi);
    }
    @Override public void onReceive(Context context, Intent intent) {
        Uri data = intent.getData();
        if (data != null) fire(context.getApplicationContext(), data.getLastPathSegment());
    }
    private static synchronized void fire(Context c, String token) {
        SharedPreferences p = state(c);
        // A previous alarm may already be queued when a new set replaces it.
        if (token == null || !token.equals(p.getString("token", null))) return;
        long late = SystemClock.elapsedRealtime() - p.getLong("due", 0);
        int group = p.getInt("group", 0);
        String exercise = p.getString("exercise", "");
        clearTimer(c);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (late > MAX_LATE_MS || !nm.areNotificationsEnabled()) return;
        PendingIntent tap = openTraining(c);
        String text = group == 0 ? "测试提醒 · 点按返回训练手记" : exercise + " · 第 " + group + " 组休息结束，点按返回训练";
        Notification n = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_rest).setContentTitle("休息时间到了").setContentText(text)
            .setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(tap).setAutoCancel(true).setTimeoutAfter(MAX_LATE_MS).build();
        try { nm.notify(NOTICE, n); } catch (SecurityException revoked) { /* Notifications disabled. */ }
    }
}
