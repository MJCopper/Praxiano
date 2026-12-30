package com.squarebow.praxiano;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.pdf.PdfDocument;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.pdf.PrintedPdfDocument;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class ScorePrinter extends PrintDocumentAdapter {
    private final Context context;
    private final File folder;
    private final int count;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PrintAttributes attributes;

    ScorePrinter(Context context, File folder, int count) {
        this.context = context.getApplicationContext();
        this.folder = folder;
        this.count = count;
    }

    @Override public void onLayout(PrintAttributes old, PrintAttributes next, CancellationSignal cancel,
                                    LayoutResultCallback callback, Bundle extras) {
        attributes = next;
        if (cancel.isCanceled()) { callback.onLayoutCancelled(); return; }
        callback.onLayoutFinished(new PrintDocumentInfo.Builder("Praxiano.pdf")
            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(count).build(), !next.equals(old));
    }

    @Override public void onWrite(PageRange[] ranges, ParcelFileDescriptor destination,
                                   CancellationSignal cancel, WriteResultCallback callback) {
        PrintAttributes layout = attributes;
        worker.execute(() -> {
            PrintedPdfDocument pdf = new PrintedPdfDocument(context, layout);
            try (ParcelFileDescriptor.AutoCloseOutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(destination)) {
                for (int i = 0; i < count; i++) {
                    if (cancel.isCanceled()) { callback.onWriteCancelled(); return; }
                    boolean include = false;
                    for (PageRange range : ranges) if (range.getStart() <= i && i <= range.getEnd()) include = true;
                    if (!include) continue;
                    Bitmap image = BitmapFactory.decodeFile(new File(folder, i + ".jpg").getPath());
                    if (image == null) throw new java.io.IOException("Missing page");
                    PdfDocument.Page page = pdf.startPage(i);
                    try {
                        Rect box = pdf.getPageContentRect();
                        float scale = Math.min((float)box.width()/image.getWidth(), (float)box.height()/image.getHeight());
                        float w = image.getWidth()*scale, h = image.getHeight()*scale;
                        float x = (box.width()-w)/2, y = (box.height()-h)/2;
                        page.getCanvas().drawBitmap(image, null, new RectF(x,y,x+w,y+h), null);
                    } finally { pdf.finishPage(page); image.recycle(); }
                }
                pdf.writeTo(out);
                if (cancel.isCanceled()) callback.onWriteCancelled();
                else callback.onWriteFinished(ranges);
            } catch (Exception e) { callback.onWriteFailed(e.getMessage()); }
            finally { pdf.close(); }
        });
    }

    @Override public void onFinish() {
        worker.execute(() -> {
            File[] pages = folder.listFiles();
            if (pages != null) for (File file : pages) file.delete();
            folder.delete();
        });
        worker.shutdown();
    }
}
