package com.supercha.remote;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.animation.DecelerateInterpolator;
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
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * SuperCha Remote: shows the phone UI that SuperCha serves from the PC, in a WebView.
 * Several computers can be saved and switched between (each keeps its own pairing cookie,
 * since every PC is a different address). Pairing: the PC's QR code "App Android" opens
 * supercha://pair?url=http://host:port/#pair=KEY, or the same link is pasted here.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "supercha";
    private static final String KEY_LIST = "computers"; // JSON [{ base, name }]
    private static final String KEY_BASE = "base";      // the one in use
    private static final int FILE_REQUEST = 7;
    private static final int BG = 0xFF0C0D11;
    private static final int CARD = 0xFF16181F;
    private static final int LINE = 0xFF2A2D38;
    private static final int ACCENT = 0xFFFF6A3D;

    private static class Computer {
        String base; String name;
        Computer(String base, String name) { this.base = base; this.name = name; }
    }

    private WebView web;
    private ScrollView pickerScroll;
    private LinearLayout pickerList;
    private LinearLayout offline;
    private TextView offlineAddr;
    private EditText linkInput;
    private String base; // http://host:port/ in use
    private final List<Computer> computers = new ArrayList<>();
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
        offline = buildOffline();
        root.addView(offline, match());
        pickerScroll = buildPicker();
        root.addView(pickerScroll, match());
        setContentView(root);

        loadComputers();
        if (!handleLink(getIntent())) {
            if (base == null) showPicker(false); else load(base);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLink(intent);
    }

    // ------------------------------------------------------------------ saved computers

    private SharedPreferences prefs() { return getSharedPreferences(PREFS, MODE_PRIVATE); }

    private void loadComputers() {
        computers.clear();
        SharedPreferences p = prefs();
        try {
            JSONArray a = new JSONArray(p.getString(KEY_LIST, "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                computers.add(new Computer(o.getString("base"), o.optString("name", "")));
            }
        } catch (Exception ignored) { }
        base = p.getString(KEY_BASE, null);
        // Version 1 kept only one address: keep it as the first saved computer.
        if (base != null && find(base) == null) { computers.add(new Computer(base, defaultName(base))); saveComputers(); }
    }

    private void saveComputers() {
        JSONArray a = new JSONArray();
        try { for (Computer c : computers) a.put(new JSONObject().put("base", c.base).put("name", c.name)); } catch (Exception ignored) { }
        prefs().edit().putString(KEY_LIST, a.toString()).putString(KEY_BASE, base).apply();
    }

    private Computer find(String b) { for (Computer c : computers) if (c.base.equals(b)) return c; return null; }

    /** "my-pc" from my-pc.tail1234.ts.net, or the IP address. */
    private static String defaultName(String b) {
        String host = Uri.parse(b).getHost();
        if (host == null) return b;
        if (host.matches("[\\d.]+")) return host;
        int dot = host.indexOf('.');
        return dot > 0 ? host.substring(0, dot) : host;
    }

    private String nameOf(String b) { Computer c = find(b); return c == null || c.name.isEmpty() ? defaultName(b) : c.name; }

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
        String b = scheme + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "") + "/";
        if (find(b) == null) computers.add(new Computer(b, defaultName(b)));
        base = b;
        saveComputers();
        if (linkInput != null) linkInput.setText("");
        // The page itself exchanges #pair=KEY for its login cookie and then drops it from the URL.
        load(link.startsWith(b) ? link : b);
        return true;
    }

    private void switchTo(String b) {
        if (b == null || find(b) == null) return;
        base = b;
        saveComputers();
        load(b);
    }

    private void load(String url) {
        failed = false;
        hidePicker();
        offline.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        web.loadUrl(url);
    }

    // ------------------------------------------------------------------ views

    private WebView buildWebView() {
        WebView w = new WebView(this);
        w.setBackgroundColor(BG);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER); // the page has its own scroll areas
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false); // the app has its own zoom setting
        s.setTextZoom(100);      // Android's font size would break the layout; use the app's zoom instead
        if (Build.VERSION.SDK_INT >= 23) s.setOffscreenPreRaster(true); // smoother scrolling
        s.setUserAgentString(s.getUserAgentString() + " SuperChaAndroid/2");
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

    /** "Máy tính": the saved computers, plus how to add another. */
    private ScrollView buildPicker() {
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG);
        sv.setFillViewport(true);
        sv.setVisibility(View.GONE);
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(22), dp(28), dp(22), dp(28));
        sv.addView(l, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        android.widget.ImageView img = new android.widget.ImageView(this);
        img.setImageResource(R.mipmap.ic_launcher);
        head.addView(img, new LinearLayout.LayoutParams(dp(44), dp(44)));
        TextView title = text("Máy tính", 24, Color.WHITE, true, Gravity.START);
        title.setPadding(dp(12), 0, 0, 0);
        head.addView(title);
        l.addView(head);
        l.addView(space(6));
        l.addView(text("Chọn máy tính đang chạy SuperCha để điều khiển. Nhấn giữ để đổi tên hoặc xoá.", 14, 0xFF9AA0AB, false, Gravity.START));
        l.addView(space(14));

        pickerList = new LinearLayout(this);
        pickerList.setOrientation(LinearLayout.VERTICAL);
        l.addView(pickerList, wrapWidth());

        l.addView(space(22));
        l.addView(text("Thêm máy tính", 17, Color.WHITE, true, Gravity.START));
        l.addView(space(6));
        l.addView(text("1. Trên máy tính mở SuperCha → Cài đặt → Điều khiển từ xa.\n2. Chọn mã QR \"App Android\".\n3. Quét bằng camera điện thoại, chọn mở bằng SuperCha.", 14, 0xFFDADDE3, false, Gravity.START));
        l.addView(space(12));
        l.addView(text("Hoặc dán link ghép nối:", 13, 0xFF9AA0AB, false, Gravity.START));
        linkInput = new EditText(this);
        linkInput.setHint("http://ten-may.ts.net:8787/#pair=…");
        linkInput.setHintTextColor(0xFF6B7180);
        linkInput.setTextColor(Color.WHITE);
        linkInput.setSingleLine(true);
        linkInput.setInputType(InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_CLASS_TEXT);
        linkInput.setBackground(rounded(0xFF1A1C23, 12, LINE));
        linkInput.setPadding(dp(14), dp(12), dp(14), dp(12));
        l.addView(linkInput, wrapWidth());
        l.addView(space(10));
        Button go = button("Kết nối", true);
        go.setOnClickListener(v -> pair(linkInput.getText().toString()));
        l.addView(go, wrapWidth());
        return sv;
    }

    private void renderPicker() {
        pickerList.removeAllViews();
        if (computers.isEmpty()) {
            pickerList.addView(text("Chưa có máy tính nào.", 14, 0xFF6B7180, false, Gravity.START));
            return;
        }
        for (Computer c : computers) {
            boolean current = c.base.equals(base);
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.HORIZONTAL);
            card.setGravity(Gravity.CENTER_VERTICAL);
            card.setPadding(dp(16), dp(14), dp(16), dp(14));
            card.setBackground(rounded(current ? 0xFF1D1A22 : CARD, 16, current ? ACCENT : LINE));
            TextView dot = new TextView(this);
            dot.setText("●");
            dot.setTextColor(current ? ACCENT : 0xFF3A3E4A);
            dot.setTextSize(12);
            card.addView(dot);
            LinearLayout info = new LinearLayout(this);
            info.setOrientation(LinearLayout.VERTICAL);
            info.setPadding(dp(12), 0, dp(8), 0);
            info.addView(text(c.name.isEmpty() ? defaultName(c.base) : c.name, 16, Color.WHITE, true, Gravity.START));
            TextView addr = text(c.base.replaceAll("/$", ""), 12.5f, 0xFF8A90A0, false, Gravity.START);
            addr.setSingleLine(true);
            addr.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
            info.addView(addr);
            card.addView(info, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            if (current) card.addView(text("Đang dùng", 12, ACCENT, true, Gravity.END));
            card.setOnClickListener(v -> switchTo(c.base));
            card.setOnLongClickListener(v -> { manage(c); return true; });
            LinearLayout.LayoutParams lp = wrapWidth();
            lp.bottomMargin = dp(10);
            pickerList.addView(card, lp);
        }
    }

    private void manage(Computer c) {
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(c.name.isEmpty() ? defaultName(c.base) : c.name)
            .setItems(new String[] { "Đổi tên", "Xoá khỏi danh sách" }, (d, which) -> {
                if (which == 0) rename(c); else remove(c);
            })
            .show();
    }

    private void rename(Computer c) {
        EditText in = new EditText(this);
        in.setText(c.name.isEmpty() ? defaultName(c.base) : c.name);
        in.setSelectAllOnFocus(true);
        in.setSingleLine(true);
        FrameLayout wrap = new FrameLayout(this);
        wrap.setPadding(dp(20), dp(8), dp(20), 0);
        wrap.addView(in);
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Đổi tên máy tính")
            .setView(wrap)
            .setPositiveButton("Lưu", (d, w) -> { c.name = in.getText().toString().trim(); saveComputers(); renderPicker(); })
            .setNegativeButton("Huỷ", null)
            .show();
    }

    private void remove(Computer c) {
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Xoá " + (c.name.isEmpty() ? defaultName(c.base) : c.name) + "?")
            .setMessage("Muốn dùng lại máy này thì quét lại mã QR trên máy tính.")
            .setPositiveButton("Xoá", (d, w) -> {
                computers.remove(c);
                if (c.base.equals(base)) { base = null; web.loadUrl("about:blank"); }
                saveComputers();
                renderPicker();
            })
            .setNegativeButton("Huỷ", null)
            .show();
    }

    private LinearLayout buildOffline() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(BG);
        l.setPadding(dp(28), dp(28), dp(28), dp(28));
        l.setClickable(true);
        l.setVisibility(View.GONE);
        android.widget.ImageView img = new android.widget.ImageView(this);
        img.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(76), dp(76));
        p.bottomMargin = dp(14);
        l.addView(img, p);
        l.addView(text("Không kết nối được máy tính", 20, Color.WHITE, true, Gravity.CENTER));
        offlineAddr = text("", 13, 0xFF9AA0AB, false, Gravity.CENTER);
        l.addView(offlineAddr);
        l.addView(space(8));
        l.addView(text("Kiểm tra máy tính đang bật, SuperCha đang chạy và Tailscale (hoặc Wi-Fi) đã kết nối. App tự thử lại mỗi 5 giây.", 14, 0xFFDADDE3, false, Gravity.CENTER));
        l.addView(space(18));
        Button again = button("Thử lại", true);
        again.setOnClickListener(v -> { if (base != null) load(base); });
        l.addView(again, wrapWidth());
        l.addView(space(10));
        Button change = button("Chọn máy tính khác", false);
        change.setOnClickListener(v -> showPicker(true));
        l.addView(change, wrapWidth());
        return l;
    }

    private void showPicker(boolean animate) {
        handler.removeCallbacks(retry);
        renderPicker();
        if (pickerScroll.getVisibility() == View.VISIBLE) return;
        pickerScroll.setVisibility(View.VISIBLE);
        if (animate) {
            pickerScroll.setTranslationY(dp(40));
            pickerScroll.setAlpha(0f);
            pickerScroll.animate().translationY(0).alpha(1f).setDuration(260).setInterpolator(new DecelerateInterpolator(2f)).start();
        }
    }

    private void hidePicker() {
        if (pickerScroll.getVisibility() != View.VISIBLE) return;
        pickerScroll.animate().translationY(dp(40)).alpha(0f).setDuration(200).withEndAction(() -> {
            pickerScroll.setVisibility(View.GONE);
            pickerScroll.setTranslationY(0);
            pickerScroll.setAlpha(1f);
        }).start();
    }

    private void showOffline() {
        offlineAddr.setText(base == null ? "" : nameOf(base) + " · " + base);
        offline.setVisibility(View.VISIBLE);
        handler.removeCallbacks(retry);
        handler.postDelayed(retry, 5000);
    }

    /** Called from the web page (window.SuperChaAndroid). */
    private class Bridge {
        @JavascriptInterface public void changeComputer() { runOnUiThread(() -> showPicker(true)); }
        @JavascriptInterface public String version() { return "2"; }
        /** [{ base, name, current }] for the page's own computer switcher. */
        @JavascriptInterface public String computers() {
            JSONArray a = new JSONArray();
            try { for (Computer c : computers) a.put(new JSONObject().put("base", c.base).put("name", nameOf(c.base)).put("current", c.base.equals(base))); } catch (Exception ignored) { }
            return a.toString();
        }
        @JavascriptInterface public void switchComputer(String b) { runOnUiThread(() -> switchTo(b)); }
        /** Status bar = the page's title-bar color, navigation bar = page background. */
        @JavascriptInterface public void setBarColors(String top, String bottom, boolean light) {
            runOnUiThread(() -> {
                try {
                    Window w = getWindow();
                    w.setStatusBarColor(Color.parseColor(top));
                    w.setNavigationBarColor(Color.parseColor(bottom));
                    int flags = w.getDecorView().getSystemUiVisibility();
                    if (Build.VERSION.SDK_INT >= 23) flags = light ? flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= 26) flags = light ? flags | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    w.getDecorView().setSystemUiVisibility(flags);
                } catch (Exception ignored) { }
            });
        }
    }

    // ------------------------------------------------------------------ lifecycle

    @Override
    public void onBackPressed() {
        if (pickerScroll.getVisibility() == View.VISIBLE) {
            if (base != null) { hidePicker(); return; }
            moveTaskToBack(true);
            return;
        }
        if (offline.getVisibility() == View.VISIBLE) { moveTaskToBack(true); return; }
        // Let the page close its menu / dialog / drawer first (App.jsx window.__superchaBack).
        web.evaluateJavascript("(function(){try{return !!(window.__superchaBack&&window.__superchaBack())}catch(e){return false}})()", (handled) -> {
            if (!"true".equals(handled)) moveTaskToBack(true); // keep the page alive: reopening is instant
        });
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
        CookieManager.getInstance().flush(); // keep the pairing cookies across restarts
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

    private TextView text(String s, float sp, int color, boolean bold, int gravity) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setGravity(gravity);
        t.setLineSpacing(0, 1.25f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(2), 0, dp(2));
        return t;
    }

    private Button button(String label, boolean primary) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTextColor(primary ? 0xFF111111 : Color.WHITE);
        b.setBackground(rounded(primary ? ACCENT : 0xFF1A1C23, 12, primary ? ACCENT : LINE));
        b.setPadding(dp(18), dp(12), dp(18), dp(12));
        b.setStateListAnimator(null);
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
