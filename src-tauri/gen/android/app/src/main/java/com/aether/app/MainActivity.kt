package com.aether.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.webkit.MimeTypeMap
import androidx.activity.enableEdgeToEdge
import androidx.annotation.Keep
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import java.io.File

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  // Called from Rust (set_title_bar_theme): the bar icons follow the app's
  // theme, which can differ from the system's. Only JNI calls it, so R8
  // would strip it from a release build without @Keep.
  @Keep
  fun setDarkBars(isDark: Boolean) {
    runOnUiThread {
      WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = !isDark
        isAppearanceLightNavigationBars = !isDark
      }
    }
  }

  // Called from Rust (open_asset): another app can read a file in this app's
  // data only through a content URI it is granted. Returns an error to show.
  @Keep
  fun openFile(path: String): String? {
    val file = File(path)
    return try {
      val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
      val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
      startActivity(
        Intent(Intent.ACTION_VIEW)
          .setDataAndType(uri, type ?: "*/*")
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
      )
      null
    } catch (e: ActivityNotFoundException) {
      "No app on this phone opens ${file.name}. Install one that opens .${file.extension} files."
    } catch (e: IllegalArgumentException) {
      // The file is outside the paths in res/xml/file_paths.xml
      "Could not open ${file.name}."
    }
  }
}
