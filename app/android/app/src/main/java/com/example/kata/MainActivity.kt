package com.example.kata

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Locale

/**
 * Abre la app web de web/ (va dentro del APK) en un WebView y le da lo que el WebView no trae solo: permiso de
 * cámara, voz del sistema, pantalla encendida, horizontal a pantalla completa, elegir un video y el botón «atrás».
 *
 * Las páginas se sirven desde https://appassets.androidplatform.net, un dominio reservado que nunca sale a internet:
 * lo contesta esta misma app con los archivos del APK. Tiene que ser https para que el WebView deje usar la cámara.
 */
class MainActivity : Activity() {

    private lateinit var raiz: FrameLayout
    private lateinit var web: WebView
    private var voz: TextToSpeech? = null
    private var vozLista = false
    private var permisoPendiente: PermissionRequest? = null
    private var archivoPendiente: ValueCallback<Array<Uri>>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // En la versión de pruebas se puede inspeccionar la página desde chrome://inspect en el PC.
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)

        web = WebView(this)
        raiz = FrameLayout(this).apply { setBackgroundColor(Color.WHITE); addView(web) }
        setContentView(raiz)
        if (Build.VERSION.SDK_INT >= 30) {
            // Desde Android 15 la app ocupa también la zona de las barras del sistema: se deja ese margen.
            raiz.setOnApplyWindowInsetsListener { v, insets ->
                val b = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                v.setPadding(b.left, b.top, b.right, b.bottom)
                insets
            }
        }

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true               // localStorage e IndexedDB (ajustes y grabaciones)
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (request.url.host == HOST) servir(request.url) else null

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                // Enlaces de fuera (p. ej. la web de la SIC): se abren en el navegador del teléfono.
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (_: ActivityNotFoundException) {
                }
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread { pedirCamara(request) }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (permisoPendiente == request) permisoPendiente = null
            }

            // «Analizar un video»: abre el selector de archivos del teléfono.
            override fun onShowFileChooser(
                view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams,
            ): Boolean {
                archivoPendiente?.onReceiveValue(null)
                archivoPendiente = callback
                // Intent propio (no params.createIntent()): así el selector elige un solo video con un toque.
                val elegir = Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = params.acceptTypes.firstOrNull { it.isNotBlank() } ?: "*/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                }
                return try {
                    startActivityForResult(elegir, ELEGIR_VIDEO)
                    true
                } catch (_: ActivityNotFoundException) {
                    archivoPendiente = null
                    false
                }
            }
        }
        web.addJavascriptInterface(Puente(), "AppAndroid")

        voz = TextToSpeech(this) { estado -> if (estado == TextToSpeech.SUCCESS) prepararVoz() }

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { atras() }
        }

        web.loadUrl("https://$HOST/index.html")
    }

    // ------------------------------------------------------------------------------------- archivos de la app web
    private fun servir(url: Uri): WebResourceResponse {
        var ruta = (url.path ?: "/").trimStart('/')
        if (ruta.isEmpty() || ruta.endsWith("/")) ruta += "index.html"
        val tipo = TIPOS[ruta.substringAfterLast('.', "").lowercase()] ?: "application/octet-stream"
        val texto = tipo.startsWith("text/") || tipo.contains("json") || tipo.contains("svg")
        return try {
            WebResourceResponse(
                tipo, if (texto) "utf-8" else null, 200, "OK",
                mapOf("Cache-Control" to "no-cache"), assets.open(ruta),
            )
        } catch (_: IOException) {
            WebResourceResponse("text/plain", "utf-8", 404, "No encontrado", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
    }

    // ------------------------------------------------------------------------------------- cámara y archivos
    private fun pedirCamara(request: PermissionRequest) {
        val video = PermissionRequest.RESOURCE_VIDEO_CAPTURE
        if (request.origin.host != HOST || video !in request.resources) {
            request.deny()
            return
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            request.grant(arrayOf(video))
        } else {
            permisoPendiente?.deny()
            permisoPendiente = request
            requestPermissions(arrayOf(Manifest.permission.CAMERA), PEDIR_CAMARA)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        if (requestCode != PEDIR_CAMARA) return
        val p = permisoPendiente ?: return
        permisoPendiente = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            p.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            p.deny()
        }
    }

    @Deprecated("Activity.onActivityResult")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == ELEGIR_VIDEO) {
            archivoPendiente?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            archivoPendiente = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    // ------------------------------------------------------------------------------------- voz
    /** Voz en español, preferiblemente latinoamericana y que funcione sin internet. */
    private fun prepararVoz() {
        val v = voz ?: return
        val espanol = try {
            v.voices.orEmpty().filter {
                it.locale.language == "es" && !it.isNetworkConnectionRequired && "notInstalled" !in it.features.orEmpty()
            }
        } catch (_: Exception) {
            emptyList()
        }
        val elegida = listOf("CO", "419", "MX", "US", "ES")
            .firstNotNullOfOrNull { pais -> espanol.firstOrNull { it.locale.country == pais } } ?: espanol.firstOrNull()
        if (elegida != null) v.voice = elegida else v.language = Locale.forLanguageTag("es")
        vozLista = true
    }

    // ------------------------------------------------------------------------------------- pantalla
    /** Horizontal y a pantalla completa (cámara) o normal (el resto de pantallas). */
    private fun ponerHorizontal(si: Boolean) {
        requestedOrientation =
            if (si) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        raiz.setBackgroundColor(if (si) Color.BLACK else Color.WHITE)
        if (Build.VERSION.SDK_INT >= 30) {
            val c = window.insetsController ?: return
            if (si) {
                c.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                c.hide(WindowInsets.Type.systemBars())
            } else {
                c.show(WindowInsets.Type.systemBars())
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = if (si) {
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            } else {
                0
            }
        }
    }

    /** Lo que la página puede pedirle al teléfono (window.AppAndroid en JavaScript). */
    inner class Puente {
        @JavascriptInterface
        fun hayVoz(): Boolean = vozLista

        @JavascriptInterface
        fun decir(texto: String, interrumpir: Boolean) {
            voz?.speak(texto, if (interrumpir) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, "kata")
        }

        @JavascriptInterface
        fun callar() {
            voz?.stop()
        }

        @JavascriptInterface
        fun pantallaEncendida(si: Boolean) = runOnUiThread {
            if (si) {
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }

        @JavascriptInterface
        fun horizontal(si: Boolean) = runOnUiThread { ponerHorizontal(si) }
    }

    // ------------------------------------------------------------------------------------- atrás y ciclo de vida
    /** La página decide (mismo efecto que su botón de volver); si ya está en el inicio, se cierra la app. */
    private fun atras() {
        web.evaluateJavascript("window.atrasAndroid ? window.atrasAndroid() : false") { r -> if (r != "true") finish() }
    }

    @Deprecated("Solo se usa en Android 12 o anterior")
    @Suppress("OVERRIDE_DEPRECATION")
    override fun onBackPressed() = atras()

    override fun onPause() {
        super.onPause()
        voz?.stop()
    }

    override fun onDestroy() {
        voz?.shutdown()
        web.destroy()
        super.onDestroy()
    }

    companion object {
        const val HOST = "appassets.androidplatform.net"
        private const val PEDIR_CAMARA = 1
        private const val ELEGIR_VIDEO = 2
        private val TIPOS = mapOf(
            "html" to "text/html", "js" to "text/javascript", "mjs" to "text/javascript", "css" to "text/css",
            "json" to "application/json", "webmanifest" to "application/manifest+json", "svg" to "image/svg+xml",
            "png" to "image/png", "wasm" to "application/wasm", "task" to "application/octet-stream",
            "md" to "text/plain", "txt" to "text/plain", "mp4" to "video/mp4",
        )
    }
}
