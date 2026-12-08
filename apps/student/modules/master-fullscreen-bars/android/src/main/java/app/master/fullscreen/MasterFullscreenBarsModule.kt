package app.master.fullscreen

import android.content.Context
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

class MasterFullscreenBarsView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {
  private var hidden = false

  fun setHidden(value: Boolean) {
    hidden = value
    post { applySystemBars() }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    post { applySystemBars() }
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (hasWindowFocus) {
      post { applySystemBars() }
    }
  }

  private fun applySystemBars() {
    val windowDecor = rootView ?: return
    MasterFullscreenBarsController.apply(windowDecor, hidden)
  }
}

object MasterFullscreenBarsController {
  fun apply(windowDecor: View, hidden: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val controller = windowDecor.windowInsetsController ?: return
      controller.systemBarsBehavior =
        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      val types = WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars()
      if (hidden) {
        controller.hide(types)
      } else {
        controller.show(types)
      }
    } else {
      windowDecor.systemUiVisibility = if (hidden) {
        (View.SYSTEM_UI_FLAG_FULLSCREEN
          or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
          or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
          or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
          or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
      } else {
        View.SYSTEM_UI_FLAG_VISIBLE
      }
    }
  }
}

class MasterFullscreenBarsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MasterFullscreenBars")

    View(MasterFullscreenBarsView::class) {
      Prop("hidden") { view: MasterFullscreenBarsView, hidden: Boolean ->
        view.setHidden(hidden)
      }
    }
  }
}
