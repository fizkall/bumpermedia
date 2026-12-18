package online.bumpermedia.okulveri;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

// Bumper Okul Verisi: https://bumpermedia.online/okul-aile sayfasini acar ve ona tarayicinin CORS
// engeline takilmayan bir ag koprusu verir (BMNative.fetch, PDF icin fetchB64, share). Mantik sitede
// durur; uygulamayi yeniden kurmadan guncellenir. Kopru yalnizca bumpermedia.online sayfasina acilir.
public class MainActivity extends Activity {
    static final String HOST = "bumpermedia.online";
    static final String HOME = "https://" + HOST + "/okul-aile";
    static final int MAX_BYTES = 8 * 1024 * 1024;
    WebView web;
    volatile boolean trusted = false;
    final ExecutorService pool = Executors.newFixedThreadPool(4);

    static boolean ours(Uri u) {
        return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost());
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.parseColor("#0E1116"));
        getWindow().setNavigationBarColor(Color.parseColor("#0E1116"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0E1116"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true); // secilen dosyalar content:// adresiyle gelir
        s.setUserAgentString(s.getUserAgentString() + " BumperOkulVerisi/1.0");
        web.addJavascriptInterface(new Bridge(), "BMNative");
        web.setWebChromeClient(new WebChromeClient() {
            // <input type="file">: sistemin dosya/foto secicisini acar (haber fotografi, haber dosyasi)
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (!trusted) { cb.onReceiveValue(null); return true; }
                if (pick != null) pick.onReceiveValue(null);
                pick = cb;
                Intent i = p.createIntent();
                i.addCategory(Intent.CATEGORY_OPENABLE);
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                String[] types = p.getAcceptTypes();
                boolean img = types != null && types.length > 0 && types[0] != null && types[0].startsWith("image/");
                if (!img) i.setType("*/*");
                try { startActivityForResult(Intent.createChooser(i, img ? "Fotoğraf seç" : "Dosya seç"), PICK); }
                catch (Exception e) { pick = null; cb.onReceiveValue(null); Toast.makeText(MainActivity.this, "Dosya seçici açılamadı", Toast.LENGTH_SHORT).show(); }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (ours(u)) return false;
                // Baska siteler uygulama icinde acilmaz (kopru onlara acik olmasin), tarayicida acilir
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { }
                return true;
            }
            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) {
                trusted = ours(Uri.parse(url));
            }
        });
        setContentView(web);
        if (b != null) web.restoreState(b); else web.loadUrl(startUrl(getIntent()));
    }

    String startUrl(Intent i) {
        if (i != null && Intent.ACTION_SEND.equals(i.getAction())) {
            String t = i.getStringExtra(Intent.EXTRA_TEXT);
            if (t != null) {
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("https?://\\S+").matcher(t);
                if (m.find()) return HOME + "?link=" + Uri.encode(m.group());
            }
        }
        return HOME;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (Intent.ACTION_SEND.equals(i.getAction())) web.loadUrl(startUrl(i));
    }

    static final int PICK = 41;
    ValueCallback<Uri[]> pick;

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != PICK || pick == null) return;
        Uri[] out = null;
        if (res == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                out = new Uri[n];
                for (int k = 0; k < n; k++) out[k] = data.getClipData().getItemAt(k).getUri();
            } else if (data.getData() != null) out = new Uri[] { data.getData() };
        }
        pick.onReceiveValue(out);
        pick = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }

    @Override
    public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }

    @Override
    protected void onDestroy() { pool.shutdownNow(); web.destroy(); super.onDestroy(); }

    void reply(final String id, final int status, final String text, final String finalUrl) {
        final String js = "window.__bmNative&&window.__bmNative(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(text) + "," + JSONObject.quote(finalUrl) + ")";
        runOnUiThread(() -> { if (trusted) web.evaluateJavascript(js, null); });
    }

    class Bridge {
        @JavascriptInterface
        public void fetch(final String id, final String url, final String method, final String headersJson, final String body) {
            if (!trusted) return;
            pool.execute(() -> {
                HttpURLConnection c = null;
                try {
                    Uri u = Uri.parse(url);
                    if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) throw new Exception("desteklenmeyen adres");
                    String m = "POST".equals(method) ? "POST" : "GET";
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setRequestMethod(m);
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(30000);
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) BumperOkulVerisi/1.0 (+https://bumpermedia.online/okul-aile)");
                    c.setRequestProperty("Accept-Language", "en-US,en;q=0.9,tr;q=0.8");
                    JSONObject h = new JSONObject(headersJson == null || headersJson.isEmpty() ? "{}" : headersJson);
                    for (Iterator<String> it = h.keys(); it.hasNext(); ) { String k = it.next(); c.setRequestProperty(k, h.getString(k)); }
                    if ("POST".equals(m) && body != null) {
                        c.setDoOutput(true);
                        try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes(StandardCharsets.UTF_8)); }
                    }
                    int st = c.getResponseCode();
                    InputStream in = st >= 400 ? c.getErrorStream() : c.getInputStream();
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    if (in != null) {
                        byte[] buf = new byte[16384]; int n;
                        while ((n = in.read(buf)) > 0 && bo.size() < MAX_BYTES) bo.write(buf, 0, n);
                        in.close();
                    }
                    reply(id, st, bo.toString("UTF-8"), c.getURL().toString());
                } catch (Exception e) {
                    reply(id, 0, String.valueOf(e.getMessage()), url);
                } finally {
                    if (c != null) c.disconnect();
                }
            });
        }

        // PDF gibi ikili dosyalar: govde base64 olarak doner (en fazla 8 MB)
        @JavascriptInterface
        public void fetchB64(final String id, final String url) {
            if (!trusted) return;
            pool.execute(() -> {
                HttpURLConnection c = null;
                try {
                    Uri u = Uri.parse(url);
                    if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) throw new Exception("desteklenmeyen adres");
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(40000);
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) BumperOkulVerisi/1.0 (+https://bumpermedia.online/okul-aile)");
                    int st = c.getResponseCode();
                    InputStream in = st >= 400 ? c.getErrorStream() : c.getInputStream();
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    if (in != null) {
                        byte[] buf = new byte[16384]; int n;
                        while ((n = in.read(buf)) > 0) { if (bo.size() + n > MAX_BYTES) throw new Exception("dosya 8 MB'tan büyük"); bo.write(buf, 0, n); }
                        in.close();
                    }
                    reply(id, st, android.util.Base64.encodeToString(bo.toByteArray(), android.util.Base64.NO_WRAP), c.getURL().toString());
                } catch (Exception e) {
                    reply(id, 0, String.valueOf(e.getMessage()), url);
                } finally {
                    if (c != null) c.disconnect();
                }
            });
        }

        // APK'ya gomulu Turk FRC takim listesi (assets/teams.json)
        @JavascriptInterface
        public String teams() {
            if (!trusted) return "{}";
            try (InputStream in = getAssets().open("teams.json")) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                return bo.toString("UTF-8");
            } catch (Exception e) { return "{}"; }
        }

        // Markdown/CSV metnini Android paylasim menusuyle gonderir
        @JavascriptInterface
        public void share(final String name, final String text) {
            if (!trusted) return;
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_SUBJECT, name);
                    i.putExtra(Intent.EXTRA_TEXT, text.length() > 400000 ? text.substring(0, 400000) : text);
                    startActivity(Intent.createChooser(i, "Paylaş: " + name));
                } catch (Exception e) { Toast.makeText(MainActivity.this, "Paylaşılamadı", Toast.LENGTH_SHORT).show(); }
            });
        }

        @JavascriptInterface
        public void done(final String msg) {
            if (!trusted) return;
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
        }
    }
}
