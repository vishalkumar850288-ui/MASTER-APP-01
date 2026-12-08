package app.master.student

import android.app.Activity
import android.app.Dialog
import android.content.Intent
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.widget.FrameLayout
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.master.fullscreen.MasterFullscreenBarsController
import com.reactnativecommunity.webview.RNCWebChromeClient
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class FullscreenBarsDialogTest {
  @Test
  fun nativeModalControllerHidesAndRestoresBothSystemBars() {
    verifyDialogBars { decor, hidden ->
      MasterFullscreenBarsController.apply(decor, hidden)
    }
  }

  @Test
  fun webViewFullscreenClientHidesAndRestoresBothSystemBars() {
    verifyDialogBars { decor, hidden ->
      RNCWebChromeClient.applyFullscreenSystemUi(decor, hidden)
    }
  }

  private fun verifyDialogBars(apply: (View, Boolean) -> Unit) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val context = instrumentation.targetContext
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: throw AssertionError("MASTER launch activity was not found")
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val activity = instrumentation.startActivitySync(intent) as Activity

    val hidden = AtomicBoolean(false)
    val restored = AtomicBoolean(false)
    val finished = CountDownLatch(1)
    var dialog: Dialog? = null

    instrumentation.runOnMainSync {
      val testDialog = Dialog(activity)
      testDialog.setContentView(FrameLayout(activity))
      testDialog.setOnShowListener {
        val decor = testDialog.window?.decorView
          ?: throw AssertionError("Fullscreen dialog window was not created")
        decor.post {
          apply(decor, true)
          decor.postDelayed({
            hidden.set(systemBarsAreHidden(decor))
            apply(decor, false)
            decor.postDelayed({
              restored.set(systemBarsAreVisible(decor))
              testDialog.dismiss()
              finished.countDown()
            }, 500)
          }, 500)
        }
      }
      dialog = testDialog
      testDialog.show()
    }

    assertTrue("Dialog window did not finish the system-bar test", finished.await(10, TimeUnit.SECONDS))
    assertTrue("Fullscreen dialog did not hide both system bars", hidden.get())
    assertTrue("Dialog did not restore both system bars", restored.get())

    instrumentation.runOnMainSync {
      dialog?.dismiss()
      activity.finish()
    }
  }

  private fun systemBarsAreHidden(view: View): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val insets = view.rootWindowInsets ?: return false
      !insets.isVisible(WindowInsets.Type.statusBars()) &&
        !insets.isVisible(WindowInsets.Type.navigationBars())
    } else {
      val flags = view.rootView.systemUiVisibility
      (flags and View.SYSTEM_UI_FLAG_FULLSCREEN) != 0 &&
        (flags and View.SYSTEM_UI_FLAG_HIDE_NAVIGATION) != 0
    }
  }

  private fun systemBarsAreVisible(view: View): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val insets = view.rootWindowInsets ?: return false
      insets.isVisible(WindowInsets.Type.statusBars()) &&
        insets.isVisible(WindowInsets.Type.navigationBars())
    } else {
      val flags = view.rootView.systemUiVisibility
      (flags and View.SYSTEM_UI_FLAG_FULLSCREEN) == 0 &&
        (flags and View.SYSTEM_UI_FLAG_HIDE_NAVIGATION) == 0
    }
  }
}
