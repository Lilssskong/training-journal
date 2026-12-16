package cn.training.journal;

import android.app.job.*;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

public final class UpdateJob extends JobService {
    private static final int ID = 8765;
    private JobParameters active;

    static void schedule(Context c) {
        if (!c.getSharedPreferences("journal", MODE_PRIVATE).contains("base")) return;
        JobScheduler scheduler = c.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(ID) == null) {
            scheduler.schedule(new JobInfo.Builder(ID, new ComponentName(c, UpdateJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                .setPeriodic(15 * 60 * 1000L).setPersisted(true).build());
        }
    }
    @Override public boolean onStartJob(JobParameters params) {
        active = params;
        JournalUpdates.check(this, () -> new Handler(Looper.getMainLooper()).post(() -> {
            if (active == params) { active = null; jobFinished(params, false); }
        }));
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) { active = null; return false; }
}
