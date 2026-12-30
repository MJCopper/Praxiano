package com.squarebow.praxiano;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyStore;
import java.nio.charset.StandardCharsets;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import android.util.Base64;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

/** SQLite connection for the shared library and practice stores. */
@CapacitorPlugin(name = "PraxianoPracticeDb")
public class PraxianoPracticeDbPlugin extends Plugin {
    private SQLiteDatabase database;

    @PluginMethod
    public void wifi(PluginCall call) {
        android.net.ConnectivityManager cm = (android.net.ConnectivityManager)
            getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
        JSObject result = new JSObject();
        result.put("connected", caps != null && caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI));
        call.resolve(result);
    }

    @PluginMethod
    public synchronized void credential(PluginCall call) {
        final String alias = "praxiano.sync";
        try {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            android.content.SharedPreferences prefs = getContext().getSharedPreferences(alias, Context.MODE_PRIVATE);
            if (Boolean.TRUE.equals(call.getBoolean("clear"))) {
                store.deleteEntry(alias);
                prefs.edit().clear().apply();
                call.resolve(new JSObject());
                return;
            }
            String value = call.getString("value");
            if (!store.containsAlias(alias) && value != null) {
                KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
                gen.init(new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
                gen.generateKey();
            }
            SecretKey key = (SecretKey) store.getKey(alias, null);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            JSObject result = new JSObject();
            if (value != null) {
                cipher.init(Cipher.ENCRYPT_MODE, key);
                byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
                if (!prefs.edit().putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                    .putString("data", Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit())
                    throw new java.io.IOException();
            } else if (prefs.contains("data")) {
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(prefs.getString("iv",""), Base64.DEFAULT)));
                result.put("value", new String(cipher.doFinal(Base64.decode(prefs.getString("data",""), Base64.DEFAULT)), StandardCharsets.UTF_8));
            }
            call.resolve(result);
        } catch (Exception error) { call.reject("Secure storage unavailable", error); }
    }

    private SQLiteDatabase database() {
        if (database == null) {
            database = getContext().openOrCreateDatabase("practice.sqlite", Context.MODE_PRIVATE, null);
            database.setForeignKeyConstraintsEnabled(true);
        }
        return database;
    }

    @PluginMethod
    public synchronized void batch(PluginCall call) {
        try {
            JSArray statements = call.getArray("statements");
            if (statements == null) throw new IllegalArgumentException("Missing statements");
            SQLiteDatabase db = database();
            db.beginTransaction();
            try {
                for (int i = 0; i < statements.length(); i++) {
                    JSONObject command = statements.getJSONObject(i);
                    String sql = command.getString("sql");
                    if (!(sql.startsWith("CREATE TABLE IF NOT EXISTS ") || sql.startsWith("CREATE INDEX IF NOT EXISTS ")
                        || sql.startsWith("INSERT ") || sql.startsWith("UPDATE ") || sql.startsWith("DELETE "))) {
                        throw new IllegalArgumentException("Invalid practice write");
                    }
                    JSONArray values = command.getJSONArray("args");
                    Object[] args = new Object[values.length()];
                    for (int j = 0; j < args.length; j++) args[j] = values.isNull(j) ? null : values.get(j);
                    if (command.has("blobIndex")) {
                        int index = command.getInt("blobIndex");
                        args[index] = Base64.decode(values.getString(index), Base64.DEFAULT);
                    }
                    db.execSQL(sql, args);
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not write practice database", error);
        }
    }

    @PluginMethod
    public synchronized void query(PluginCall call) {
        try {
            String sql = call.getString("sql");
            if (sql == null || !sql.trim().startsWith("SELECT ")) throw new IllegalArgumentException("Invalid practice query");
            JSArray values = call.getArray("args");
            if (values == null) throw new IllegalArgumentException("Missing query arguments");
            String[] args = new String[values.length()];
            for (int i = 0; i < args.length; i++) args[i] = values.getString(i);
            JSArray rows = new JSArray();
            try (Cursor cursor = database().rawQuery(sql, args)) {
                String[] columns = cursor.getColumnNames();
                while (cursor.moveToNext()) {
                    JSObject row = new JSObject();
                    for (int i = 0; i < columns.length; i++) {
                        String name = columns[i];
                        switch (cursor.getType(i)) {
                            case Cursor.FIELD_TYPE_BLOB: row.put(name, Base64.encodeToString(cursor.getBlob(i), Base64.NO_WRAP)); break;
                            case Cursor.FIELD_TYPE_NULL: row.put(name, JSONObject.NULL); break;
                            case Cursor.FIELD_TYPE_INTEGER: row.put(name, cursor.getLong(i)); break;
                            case Cursor.FIELD_TYPE_FLOAT: row.put(name, cursor.getDouble(i)); break;
                            default: row.put(name, cursor.getString(i));
                        }
                    }
                    rows.put(row);
                }
            }
            JSObject result = new JSObject();
            result.put("rows", rows);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not read practice database", error);
        }
    }

    @Override
    protected synchronized void handleOnDestroy() {
        if (database != null) {
            database.close();
            database = null;
        }
        super.handleOnDestroy();
    }
}
