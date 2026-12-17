package io.github.dtxqwq.pics2beads

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        val bars = SystemBarStyle.light(Color.TRANSPARENT, Color.DKGRAY)
        enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
        super.onCreate(savedInstanceState)

        // Keep the entire WebView, including modal dialogs, inside the usable screen.
        val content = findViewById<View>(android.R.id.content)
        content.setBackgroundColor(Color.rgb(234, 243, 252))
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val types = WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            val safe = insets.getInsets(types)
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(content)
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        onBackPressedDispatcher.addCallback(this) {
            // Honor the same cancel handlers as Escape, including pending edits and exports.
            webView.evaluateJavascript("""
                (() => {
                  const dialog = document.querySelector('dialog[open]')
                  if (!dialog) return false
                  if (dialog.requestClose) dialog.requestClose()
                  else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
                  return true
                })()
            """.trimIndent()) { handled ->
                if (handled != "true" && !isFinishing && !isDestroyed) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
            }
        }
    }
}
