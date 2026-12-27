package com.rommat.tv

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private var webView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    webView.isFocusable = true
    webView.isFocusableInTouchMode = true
    webView.requestFocus()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    // Su Android TV il primo tasto del telecomando non deve andare perso
    // mentre il WebView acquisisce il fuoco nativo: lo richiediamo appena
    // la finestra diventa attiva.
    if (hasFocus) webView?.requestFocus()
  }

  /** Apre un link esterno nel browser di sistema (es. pagina release GitHub). */
  fun openUrl(url: String) {
    try {
      val intent = android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))
      intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
      startActivity(intent)
    } catch (_: Exception) {
      // Nessun browser disponibile: l'utente può aprire il link da un altro dispositivo.
    }
  }
}
