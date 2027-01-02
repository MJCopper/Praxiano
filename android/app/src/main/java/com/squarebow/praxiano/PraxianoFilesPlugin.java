package com.squarebow.praxiano;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Imports Android document URIs into the app-private MIDI library. */
@CapacitorPlugin(name = "PraxianoFiles")
public class PraxianoFilesPlugin extends Plugin {
    @PluginMethod
    public void printPages(PluginCall call) {
        String id = call.getString("id", "");
        int count = call.getInt("count", 0);
        if (!id.matches("[0-9a-f-]{36}") || count < 1) { call.reject("Invalid print job"); return; }
        File folder = new File(getContext().getCacheDir(), "print-" + id);
        getActivity().runOnUiThread(() -> {
            try {
                android.print.PrintManager manager = (android.print.PrintManager)getActivity().getSystemService(Context.PRINT_SERVICE);
                manager.print("Praxiano", new ScorePrinter(getActivity(), folder, count), new android.print.PrintAttributes.Builder().setMediaSize(android.print.PrintAttributes.MediaSize.ISO_A4).build());
                call.resolve();
            } catch (RuntimeException e) { call.reject("Printing unavailable", e); }
        });
    }

    static final Set<String> SUPPORTED = new HashSet<>(Arrays.asList("mid", "midi", "kar"));

    static final Set<String> SCORES = new HashSet<>(Arrays.asList(
            "musicxml", "xml", "mxl", "gp", "gp3", "gp4", "gp5", "gpx", "cap"));
    static { SUPPORTED.addAll(SCORES); }

    /** Library paths (e.g. "/Library/Song.mid") not yet picked up by the web app */
    static final List<String> pending = new ArrayList<>();
    private static final java.util.concurrent.ExecutorService imports = java.util.concurrent.Executors.newSingleThreadExecutor();
    private static WeakReference<PraxianoFilesPlugin> instance = new WeakReference<>(null);

    @Override
    public void load() { instance = new WeakReference<>(this); }

    @PluginMethod
    public void takePending(PluginCall call) {
        JSArray paths = new JSArray();
        synchronized (pending) {
            for (String p : pending) paths.put(p);
            pending.clear();
        }
        JSObject ret = new JSObject();
        ret.put("paths", paths);
        call.resolve(ret);
    }

    // ── Import from inside the app ──────────────────────────────────────────
    @PluginMethod
    public void importFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, call.getBoolean("multiple", false));

        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        List<Uri> uris = new ArrayList<>();
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
            else if (data.getData() != null) uris.add(data.getData());
        }
        imports.execute(() -> {
            ImportReport report = new ImportReport();
            for (Uri uri : uris) importDocument(getContext(), uri, displayName(getContext(), uri), libraryDir(getContext()), report);
            if (!uris.isEmpty() && report.paths.length() == 0 && !Boolean.TRUE.equals(call.getBoolean("multiple"))) {
                call.reject("Choose a valid MIDI file (up to 32 MB).");
            } else call.resolve(report.result());
        });
    }

    @PluginMethod
    public void importFolder(PluginCall call) {
        startActivityForResult(call, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "pickedFolder");
    }

    @ActivityCallback
    private void pickedFolder(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        Uri tree = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        imports.execute(() -> {
            ImportReport report = new ImportReport();
            if (tree != null) {
                try {
                    importTree(getContext(), tree, report);
                } catch (RuntimeException ex) {
                    report.failed++;
                }
            }
            call.resolve(report.result());
        });
    }

    private static final class ImportReport {
        final JSArray paths = new JSArray();
        String manifest;
        final JSObject sidecars = new JSObject();
        int sidecarBytes;
        int imported, existing, failed, skipped;

        JSObject result() {
            JSObject object = new JSObject();
            object.put("paths", paths);
            object.put("sidecars", sidecars);
            if (manifest != null) object.put("manifest", manifest);
            object.put("imported", imported);
            object.put("existing", existing);
            object.put("failed", failed);
            object.put("skipped", skipped);
            return object;
        }
    }

    private static final class Folder {
        final String id;
        final File destination;
        Folder(String id, File destination) {
            this.id = id;
            this.destination = destination;
        }
    }

    private static void importTree(Context ctx, Uri tree, ImportReport report) {
        String rootId = DocumentsContract.getTreeDocumentId(tree);
        Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, rootId);
        ArrayDeque<Folder> pendingFolders = new ArrayDeque<>();
        pendingFolders.add(new Folder(rootId, new File(libraryDir(ctx), safeSegment(displayName(ctx, root)))));
        Set<String> visited = new HashSet<>();
        String[] columns = { DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE };
        while (!pendingFolders.isEmpty()) {
            Folder folder = pendingFolders.removeFirst();
            if (!visited.add(folder.id)) continue;
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder.id);
            try (Cursor cursor = ctx.getContentResolver().query(children, columns, null, null, null)) {
                if (cursor == null) { report.failed++; continue; }
                while (cursor.moveToNext()) {
                    String id = cursor.getString(0);
                    String name = cursor.getString(1);
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(2))) {
                        pendingFolders.add(new Folder(id, new File(folder.destination, safeSegment(name))));
                    } else if ((folder.id.equals(rootId) && "Lessons.json".equals(name)) || "file.json".equals(name)) {
                        boolean sidecar = "file.json".equals(name);
                        int limit = sidecar ? Math.min(65536, 4194304 - report.sidecarBytes) : 4194304;
                        if (limit <= 0) continue;
                        Uri document = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                        try (InputStream input = ctx.getContentResolver().openInputStream(document);
                             java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream()) {
                            byte[] buf = new byte[8192];
                            if (input == null) throw new IOException();
                            for (int n; (n = input.read(buf)) >= 0;) {
                                if (out.size() + n > limit) throw new IOException();
                                out.write(buf, 0, n);
                            }
                            if (sidecar) {
                                String relative = folder.destination.getAbsolutePath().substring(libraryDir(ctx).getAbsolutePath().length());
                                report.sidecars.put("/Library" + relative, out.toString("UTF-8"));
                                report.sidecarBytes += out.size();
                            } else report.manifest = out.toString("UTF-8");
                        } catch (IOException e) { if (!sidecar) report.failed++; }
                    } else {
                        importDocument(ctx, DocumentsContract.buildDocumentUriUsingTree(tree, id),
                                name, folder.destination, report);
                    }
                }
            } catch (RuntimeException ex) {
                report.failed++;
            }
        }
    }

    private static String safeSegment(String name) {
        String safe = name == null ? "" : name.replace('/', '_').replace('\\', '_').trim();
        return safe.isEmpty() || safe.equals(".") || safe.equals("..") ? "Imported" : safe;
    }

    private static void importDocument(Context ctx, Uri uri, String name, File folder, ImportReport report) {
        if (name == null || (!SUPPORTED.contains(ext(name)) && !"pdf".equals(ext(name)))) { report.skipped++; return; }
        String path = importIntoLibrary(ctx, uri, name, folder, report);
        if (path == null) report.failed++;
        else if (!"pdf".equals(ext(name))) report.paths.put(path);
    }

    static List<String> importAll(Context ctx, List<Uri> uris) {
        List<String> paths = new ArrayList<>();
        for (Uri uri : uris) {
            if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) continue;
            String name = displayName(ctx, uri);
            if (!SUPPORTED.contains(ext(name))) continue;
            String path = importIntoLibrary(ctx, uri, name);
            if (path != null) paths.add(path);
        }
        return paths;
    }

    // ── Files opened or shared from other apps ──────────────────────────────
    static void handleIntent(Context ctx, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) uris.add(intent.getData());
        else if (Intent.ACTION_SEND.equals(action)) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        }
        if (uris.isEmpty()) return;
        Context app = ctx.getApplicationContext();
        imports.execute(() -> {
            List<String> paths = importAll(app, uris);
            synchronized (pending) { pending.addAll(paths); }
            PraxianoFilesPlugin plugin = instance.get();
            if (!paths.isEmpty() && plugin != null) {
                plugin.notifyListeners("fileOpened", new JSObject());
            }
        });
    }

    // ── Copy into the library ───────────────────────────────────────────────
    static File libraryDir(Context ctx) {
        return new File(ctx.getFilesDir(), "Library");
    }

    /** Returns the library path ("/Library/Song.mid"), reusing an identical copy */
    static synchronized String importIntoLibrary(Context ctx, Uri uri, String name) {
        return importIntoLibrary(ctx, uri, name, libraryDir(ctx), null);
    }

    private static synchronized String importIntoLibrary(Context ctx, Uri uri, String name, File lib, ImportReport report) {
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) return null;
        if (!lib.isDirectory() && !lib.mkdirs()) return null;
        String safe = safeSegment(name);
        String relativeFolder = lib.getAbsolutePath().substring(libraryDir(ctx).getAbsolutePath().length());
        String stem = stem(safe), e = ext(safe);
        byte[] bytes;
        try (InputStream in = ctx.getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            bytes = readAll(in);
        } catch (IOException | SecurityException ex) {
            return null;
        }
        boolean standardMidi = bytes.length >= 14 && bytes[0] == 'M' && bytes[1] == 'T'
                && bytes[2] == 'h' && bytes[3] == 'd';
        boolean riffMidi = bytes.length >= 20 && bytes[0] == 'R' && bytes[1] == 'I'
                && bytes[2] == 'F' && bytes[3] == 'F' && bytes[8] == 'R'
                && bytes[9] == 'M' && bytes[10] == 'I' && bytes[11] == 'D';
        if ("pdf".equals(e)) {
            if (bytes.length < 5 || bytes[0]!='%' || bytes[1]!='P' || bytes[2]!='D' || bytes[3]!='F' || bytes[4]!='-') return null;
        } else if (SCORES.contains(e)) {
            if (bytes.length < 4) return null;
            if ("musicxml".equals(e) || "xml".equals(e)) {
                String header = new String(bytes, 0, Math.min(65536, bytes.length),
                        java.nio.charset.StandardCharsets.UTF_8).replace("\u0000", "");
                if (!header.contains("<score-partwise") && !header.contains("<score-timewise")) return null;
            }
        } else if (!standardMidi && !riffMidi) return null;
        File dest = new File(lib, safe);
        for (int n = 2; dest.exists(); n++) {
            if (sameContent(dest, bytes)) {
                if (report != null) report.existing++;
                return "/Library" + relativeFolder + "/" + dest.getName();
            }
            dest = new File(lib, stem + " (" + n + ")." + e);
        }
        android.util.AtomicFile file = new android.util.AtomicFile(dest);
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(bytes);
            file.finishWrite(out);
        } catch (IOException ex) {
            file.failWrite(out);
            return null;
        }
        if (report != null) report.imported++;
        return "/Library" + relativeFolder + "/" + dest.getName();
    }

    private static boolean sameContent(File f, byte[] bytes) {
        if (f.length() != bytes.length) return false;
        try (InputStream in = new FileInputStream(f)) {
            return Arrays.equals(readAll(in), bytes);
        } catch (IOException ex) {
            return false;
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        for (int r; (r = in.read(buf)) > 0; ) {
            if (out.size() + r > 32 * 1024 * 1024) throw new IOException("MIDI file is too large");
            out.write(buf, 0, r);
        }
        return out.toByteArray();
    }

    static String displayName(Context ctx, Uri uri) {
        String name = null;
        if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            try (Cursor c = ctx.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (Exception ignored) {}
        }
        if (name == null) name = uri.getLastPathSegment();
        return name != null ? name : "Song.mid";
    }

    static String ext(String name) {
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    static String stem(String name) {
        int dot = name.lastIndexOf('.');
        return dot < 0 ? name : name.substring(0, dot);
    }

}
