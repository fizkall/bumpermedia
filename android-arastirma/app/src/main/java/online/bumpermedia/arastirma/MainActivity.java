package online.bumpermedia.arastirma;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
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

// Bumper Arastirma: https://bumpermedia.online/arastirma sayfasini acar ve ona tarayicinin CORS
// engeline takilmayan bir ag koprusu (BMNative.fetch) verir. Arastirma mantigi sitede durur;
// uygulamayi yeniden kurmadan guncellenir. Kopru yalnizca bumpermedia.online sayfasina acilir.
public class MainActivity extends Activity {
    static final String HOST = "bumpermedia.online";
    static final String HOME = "https://" + HOST + "/arastirma";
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
        getWindow().setStatusBarColor(Color.parseColor("#0E1714"));
        getWindow().setNavigationBarColor(Color.parseColor("#0E1714"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0E1714"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " BumperArastirma/1.0");
        web.addJavascriptInterface(new Bridge(), "BMNative");
        web.setWebChromeClient(new WebChromeClient());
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
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) BumperArastirma/1.0 (+https://bumpermedia.online/arastirma)");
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

        @JavascriptInterface
        public void done(final String msg) {
            if (!trusted) return;
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
        }
    }
}
