package cn.training.journal;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.SystemClock;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class JournalUpdates {
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static final int MAX_BYTES = 64 * 1024 * 1024;
    private static volatile String readyName = "";
    private static volatile boolean downloading;
    private static boolean restored, queued;
    private static long nextCheck;

    static File readyFile(Context c) { return new File(c.getFilesDir(), "journal-update.apk"); }
    static String readyName() { return readyName; }
    static boolean downloading() { return downloading; }

    static synchronized void restore(Context context) {
        if (restored) return;
        restored = true;
        Context c = context.getApplicationContext();
        worker.execute(() -> {
            new File(c.getFilesDir(), "journal-update.part.apk").delete();
            File file = readyFile(c);
            if (!file.isFile()) return;
            try {
                readyName = inspect(c, file).versionName;
            } catch (Exception invalid) { file.delete(); }
        });
    }

    // The foreground and scheduled checks share a queue and one private download.
    static synchronized void check(Context context, Runnable finished) {
        restore(context);
        if (queued || SystemClock.elapsedRealtime() < nextCheck) {
            if (finished != null) worker.execute(finished);
            return;
        }
        Context c = context.getApplicationContext();
        String base = c.getSharedPreferences("journal", Context.MODE_PRIVATE).getString("base", "");
        if (base.isEmpty()) { if (finished != null) worker.execute(finished); return; }
        queued = true;
        worker.execute(() -> {
            long delay = 60000;
            try { fetchUpdate(c, base); }
            catch (Exception e) { delay = 15000; android.util.Log.i("JournalUpdates", "Update check will retry", e); }
            finally {
                synchronized (JournalUpdates.class) {
                    downloading = false;
                    nextCheck = SystemClock.elapsedRealtime() + delay;
                    queued = false;
                }
                if (finished != null) finished.run();
            }
        });
    }

    private static HttpURLConnection connect(String url) throws IOException {
        HttpURLConnection conn = (HttpURLConnection)new URL(url).openConnection(Proxy.NO_PROXY);
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(3000);
        conn.setReadTimeout(8000);
        conn.setUseCaches(false);
        return conn;
    }
    private static JSONObject release(String base) throws Exception {
        HttpURLConnection conn = connect(base + "/api/android-update");
        try {
            if (conn.getResponseCode() != 200) throw new IOException("版本信息暂不可用");
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[1024]; int n;
                while ((n = in.read(buffer)) != -1) {
                    if (out.size()+n > 4096) throw new IOException("版本信息过大");
                    out.write(buffer,0,n);
                }
                return new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
            }
        } finally { conn.disconnect(); }
    }

    private static PackageInfo inspect(Context c, File file) throws Exception {
        PackageManager pm = c.getPackageManager();
        PackageInfo own = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
        PackageInfo apk = pm.getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNATURES);
        if (apk == null || !own.packageName.equals(apk.packageName) || apk.versionCode <= own.versionCode ||
            apk.versionName == null || apk.versionName.isEmpty() || own.signatures == null || own.signatures.length == 0 ||
            !Arrays.equals(own.signatures, apk.signatures)) throw new IOException("安装包版本或签名不匹配");
        return apk;
    }

    private static void fetchUpdate(Context c, String base) throws Exception {
        JSONObject info = release(base);
        int version = info.getInt("versionCode");
        int installed = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode;
        if (version <= installed) return;
        File ready = readyFile(c);
        if (!readyName.isEmpty()) {
            try { if (inspect(c, ready).versionCode >= version) return; }
            catch (Exception invalid) { readyName = ""; ready.delete(); }
        }
        long size = info.getLong("size");
        String hash = info.getString("sha256");
        if (size <= 0 || size > MAX_BYTES || !hash.matches("[a-f0-9]{64}")) throw new IOException("安装包信息无效");
        downloading = true;
        File part = new File(c.getFilesDir(), "journal-update.part.apk");
        HttpURLConnection conn = connect(base + "/download/training-journal.apk");
        try {
            if (conn.getResponseCode() != 200) throw new IOException("安装包暂不可用");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long count = 0;
            try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buffer = new byte[16384]; int n;
                while ((n = in.read(buffer)) != -1) {
                    count += n;
                    if (count > size) throw new IOException("安装包大小不匹配");
                    digest.update(buffer,0,n);
                    out.write(buffer,0,n);
                }
            }
            StringBuilder actual = new StringBuilder(64);
            for (byte b : digest.digest()) actual.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
            if (count != size || !hash.contentEquals(actual)) throw new IOException("安装包不完整");
            PackageInfo apk = inspect(c, part);
            if (apk.versionCode != version) throw new IOException("发布版本与安装包不符");
            Files.move(part.toPath(), ready.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            readyName = apk.versionName;
        } finally { conn.disconnect(); part.delete(); }
    }
}
