package com.hvacpro.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleTestoIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleTestoIntent(intent);
    }

    private void handleTestoIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;

        String scheme = data.getScheme();
        if (scheme != null && scheme.startsWith("testoapp+")) {
            String json = data.getQueryParameter("json");
            if (json != null && !json.isEmpty()) {
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('testo-callback', { detail: '" +
                    json.replace("'", "\\'") + "' }));",
                    null
                );
            }
        }
    }
}
