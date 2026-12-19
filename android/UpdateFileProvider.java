package cn.training.journal;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

public final class UpdateFileProvider extends ContentProvider {
    static final Uri URI = Uri.parse("content://cn.training.journal.updates/training-journal.apk");
    static final String MIME = "application/vnd.android.package-archive";

    @Override public boolean onCreate() { return true; }
    private boolean isCard(Uri uri) {
        return uri != null && uri.toString().matches("content://cn[.]training[.]journal[.]updates/cards/[a-f0-9]{32}[.]png");
    }
    private File file(Uri uri) {
        if (URI.equals(uri)) return JournalUpdates.readyFile(getContext());
        if (isCard(uri)) return new File(new File(getContext().getCacheDir(),"cards"),uri.getLastPathSegment());
        throw new IllegalArgumentException();
    }
    @Override public String getType(Uri uri) { return URI.equals(uri) ? MIME : isCard(uri) ? "image/png" : null; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (getType(uri)==null || !"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri, String[] projection, String where, String[] args, String order) {
        File file = file(uri);
        String[] columns = projection == null ? new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE} : projection;
        MatrixCursor cursor = new MatrixCursor(columns);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String name : columns) {
            if (OpenableColumns.DISPLAY_NAME.equals(name)) row.add(URI.equals(uri) ? "training-journal.apk" : file.getName());
            else if (OpenableColumns.SIZE.equals(name)) row.add(file.length());
            else row.add(null);
        }
        return cursor;
    }
    @Override public Uri insert(Uri u, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri u, ContentValues values, String where, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u, String where, String[] args) { throw new UnsupportedOperationException(); }
}
