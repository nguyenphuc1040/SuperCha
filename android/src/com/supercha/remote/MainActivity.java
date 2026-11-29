package com.supercha.remote;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * SuperCha Remote: shows the phone UI that SuperCha serves from the PC, in a WebView.
 * Pairing: the PC's QR code "App Android" opens supercha://pair?url=http://host:port/#pair=KEY,
 * or the same link is pasted on the setup screen. The address is remembered; the pairing cookie
 * is kept by the WebView, so the app opens straight into the chat afterwards.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "supercha";
    private static final String KEY_BASE = "base";
    private static final int FILE_REQUEST = 7;
    private static final int BG = 0xFF0C0D11;
    private static final int ACCENT = 0xFFFF6A3D;

    private WebView web;
    private LinearLayout setup;
    private LinearLayout offline;
    private TextView offlineAddr;
    private EditText linkInput;
    private String base; // http://host:port/
    private boolean failed;
    private ValueCallback<Uri[]> fileCallback;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable retry = new Runnable() {
        @Override public void run() { if (offline.getVisibility() == View.VISIBLE && base != null) load(base); }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = buildWebView();
        root.addView(web, match());
        setup = buildSetup();
        root.addView(setup, match());
        offline = buildOffline();
        root.addView(offline, match());
        setContentView(root);

        base = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_BASE, null);
        if (!handleLink(getIntent())) {
            if (base == null) showSetup(); else load(base);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLink(intent);
    }

    // ------------------------------------------------------------------ pairing

    /** supercha://pair?url=... or a pasted http(s) link. Returns true when it started a pairing. */
    private boolean handleLink(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null) return false;
        String link = "supercha".equals(data.getScheme()) ? data.getQueryParameter("url") : data.toString();
        return pair(link);
    }

    private boolean pair(String link) {
        if (link == null) return false;
        link = link.trim();
        Uri u = Uri.parse(link);
        String scheme = u.getScheme();
        if (u.getHost() == null || !("http".equals(scheme) || "https".equals(scheme))) {
            toast("Link không hợp lệ. Dùng link trong Cài đặt → Điều khiển từ xa trên máy tính.");
            return false;
        }
        base = scheme + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "") + "/";
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_BASE, base).apply();
        // The page itself exchanges #pair=KEY for its login cookie and then drops it from the URL.
        load(link.startsWith(base) ? link : base);
        return true;
    }

    private void load(String url) {
        failed = false;
        setup.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        web.loadUrl(url);
    }

    // ------------------------------------------------------------------ views

    private WebView buildWebView() {
        WebView w = new WebView(this);
        w.setBackgroundColor(BG);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false); // the app has its own zoom setting
        s.setUserAgentString(s.getUserAgentString() + " SuperChaAndroid/1");
        CookieManager.getInstance().setAcceptCookie(true);
        w.addJavascriptInterface(new Bridge(), "SuperChaAndroid");
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (base != null && u.toString().startsWith(base)) return false;
                // Links in chats (docs, GitHub...) open in the phone's browser, not inside the app.
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { failed = false; }
            @Override
            public void onPageFinished(WebView view, String url) {
                if (!failed) { offline.setVisibility(View.GONE); handler.removeCallbacks(retry); }
            }
            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) { failed = true; showOffline(); }
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(Intent.createChooser(pick, "Đính kèm"), FILE_REQUEST); }
                catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });
        return w;
    }

    private LinearLayout buildSetup() {
        LinearLayout l = column();
        ImageLogo(l);
        l.addView(text("SuperCha Remote", 24, Color.WHITE, true));
        l.addView(text("Điều khiển SuperCha đang chạy trên máy tính.", 15, 0xFFB8BCC6, false));
        l.addView(space(18));
        l.addView(text("1. Trên máy tính mở Cài đặt → Điều khiển từ xa.\n2. Chọn mã QR \"App Android\".\n3. Quét bằng camera điện thoại, chọn mở bằng SuperCha.", 14, 0xFFDADDE3, false));
        l.addView(space(18));
        l.addView(text("Hoặc dán link ghép nối:", 13, 0xFF9AA0AB, false));
        linkInput = new EditText(this);
        linkInput.setHint("http://ten-may.ts.net:8787/#pair=…");
        linkInput.setHintTextColor(0xFF6B7180);
        linkInput.setTextColor(Color.WHITE);
        linkInput.setSingleLine(true);
        linkInput.setInputType(InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_CLASS_TEXT);
        linkInput.setBackground(rounded(0xFF1A1C23, 12, 0xFF2E3240));
        linkInput.setPadding(dp(14), dp(12), dp(14), dp(12));
        l.addView(linkInput, wrapWidth());
        l.addView(space(12));
        Button go = button("Kết nối", true);
        go.setOnClickListener(v -> pair(linkInput.getText().toString()));
        l.addView(go, wrapWidth());
        return l;
    }

    private LinearLayout buildOffline() {
        LinearLayout l = column();
        l.setVisibility(View.GONE);
        ImageLogo(l);
        l.addView(text("Không kết nối được máy tính", 20, Color.WHITE, true));
        offlineAddr = text("", 13, 0xFF9AA0AB, false);
        l.addView(offlineAddr);
        l.addView(space(8));
        l.addView(text("Kiểm tra máy tính đang bật, SuperCha đang chạy và Tailscale (hoặc Wi-Fi) đã kết nối. App tự thử lại mỗi 5 giây.", 14, 0xFFDADDE3, false));
        l.addView(space(18));
        Button again = button("Thử lại", true);
        again.setOnClickListener(v -> { if (base != null) load(base); });
        l.addView(again, wrapWidth());
        l.addView(space(10));
        Button change = button("Đổi máy tính", false);
        change.setOnClickListener(v -> showSetup());
        l.addView(change, wrapWidth());
        return l;
    }

    private void showSetup() {
        handler.removeCallbacks(retry);
        offline.setVisibility(View.GONE);
        setup.setVisibility(View.VISIBLE);
        if (base != null) linkInput.setText("");
    }

    private void showOffline() {
        offlineAddr.setText(base == null ? "" : base);
        offline.setVisibility(View.VISIBLE);
        handler.removeCallbacks(retry);
        handler.postDelayed(retry, 5000);
    }

    /** Called from the web page (Settings on the phone). */
    private class Bridge {
        @JavascriptInterface public void changeComputer() { runOnUiThread(MainActivity.this::showSetup); }
        @JavascriptInterface public String version() { return "1"; }
    }

    // ------------------------------------------------------------------ lifecycle

    @Override
    public void onBackPressed() {
        if (setup.getVisibility() == View.VISIBLE && base != null) { setup.setVisibility(View.GONE); return; }
        if (offline.getVisibility() != View.VISIBLE && web.canGoBack()) { web.goBack(); return; }
        super.onBackPressed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (offline.getVisibility() == View.VISIBLE && base != null) load(base);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        CookieManager.getInstance().flush(); // keep the pairing cookie across restarts
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_REQUEST || fileCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                result = new Uri[clip.getItemCount()];
                for (int i = 0; i < clip.getItemCount(); i++) result[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                result = new Uri[] { data.getData() };
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    // ------------------------------------------------------------------ small UI helpers

    private void ImageLogo(LinearLayout l) {
        android.widget.ImageView img = new android.widget.ImageView(this);
        img.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(76), dp(76));
        p.bottomMargin = dp(14);
        l.addView(img, p);
    }

    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(BG);
        l.setPadding(dp(28), dp(28), dp(28), dp(28));
        l.setClickable(true);
        return l;
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        t.setLineSpacing(0, 1.25f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(3), 0, dp(3));
        return t;
    }

    private Button button(String label, boolean primary) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTextColor(primary ? 0xFF111111 : Color.WHITE);
        b.setBackground(rounded(primary ? ACCENT : 0xFF1A1C23, 12, primary ? ACCENT : 0xFF2E3240));
        b.setPadding(dp(18), dp(12), dp(18), dp(12));
        return b;
    }

    private GradientDrawable rounded(int fill, int radiusDp, int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(radiusDp));
        d.setStroke(dp(1), stroke);
        return d;
    }

    private View space(int h) { View v = new View(this); v.setLayoutParams(new LinearLayout.LayoutParams(1, dp(h))); return v; }
    private FrameLayout.LayoutParams match() { return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT); }
    private LinearLayout.LayoutParams wrapWidth() { return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); }
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }
}
