import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const chromePath = path.join(root, 'node_modules/react-native-webview/android/src/main/java/com/reactnativecommunity/webview/RNCWebChromeClient.java');
const managerPath = path.join(root, 'node_modules/react-native-webview/android/src/main/java/com/reactnativecommunity/webview/RNCWebViewManagerImpl.kt');

if (!fs.existsSync(chromePath) || !fs.existsSync(managerPath)) {
  const message = 'react-native-webview Android sources were not installed in this workspace; skipping the optional postinstall patch.';
  if (process.env.REQUIRE_WEBVIEW_FULLSCREEN_PATCH === '1') throw new Error(message);
  console.log(message);
  process.exit(0);
}

let chrome = fs.readFileSync(chromePath, 'utf8').replace(/\\r\\n/g, '\\n');
let manager = fs.readFileSync(managerPath, 'utf8').replace(/\\r\\n/g, '\\n');

if (!chrome.includes('public static void applyFullscreenSystemUi')) {
  const importAnchor = 'import android.view.View;\\n';
  if (!chrome.includes(importAnchor)) throw new Error('Could not locate Android View import in RNCWebChromeClient.java.');
  chrome = chrome.replace(importAnchor, importAnchor + 'import android.view.WindowInsets;\\nimport android.view.WindowInsetsController;\\n');

  const constantAnchor = '            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;\\n';
  if (!chrome.includes(constantAnchor)) throw new Error('Could not locate WebView fullscreen UI flags.');
  const helper = `
    
    /**
     * Hide/show bars through WindowInsetsController on Android 11+.
     * Legacy decor flags are retained only for Android 10 and older.
     */
    public static void applyFullscreenSystemUi(View view, boolean hidden) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Runnable apply = () -> {
                WindowInsetsController controller = view.getWindowInsetsController();
                if (controller == null) return;
                controller.setSystemBarsBehavior(
                    WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                int types = WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars();
                if (hidden) {
                    controller.hide(types);
                } else {
                    controller.show(types);
                }
            };
            if (hidden) {
                view.post(apply);
            } else {
                apply.run();
            }
        } else {
            if (hidden) {
                view.post(() -> view.setSystemUiVisibility(FULLSCREEN_SYSTEM_UI_VISIBILITY));
            } else {
                view.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
        }
    }
`;
  chrome = chrome.replace(constantAnchor, constantAnchor + helper);

  const resumeOld = `    @Override
    public void onHostResume() {
        if (mVideoView != null && mVideoView.getSystemUiVisibility() != FULLSCREEN_SYSTEM_UI_VISIBILITY) {
            mVideoView.setSystemUiVisibility(FULLSCREEN_SYSTEM_UI_VISIBILITY);
        }
    }`;
  const resumeNew = `    @Override
    public void onHostResume() {
        if (mVideoView != null) {
            applyFullscreenSystemUi(mVideoView, true);
        }
    }`;
  if (!chrome.includes(resumeOld)) throw new Error('Could not locate WebView fullscreen resume handler.');
  chrome = chrome.replace(resumeOld, resumeNew);
}

const oldHide = '                        mVideoView.systemUiVisibility = FULLSCREEN_SYSTEM_UI_VISIBILITY\\n';
manager = manager.replace(oldHide, '');
const addAnchor = '                        rootView.addView(mVideoView, FULLSCREEN_LAYOUT_PARAMS)';
if (!manager.includes(addAnchor)) throw new Error('Could not locate WebView fullscreen view attachment.');
if (!manager.includes('applyFullscreenSystemUi(mVideoView, true)')) {
  manager = manager.replace(addAnchor, addAnchor + '\\n                        RNCWebChromeClient.applyFullscreenSystemUi(mVideoView, true);');
}
const removeAnchor = '                        rootView.removeView(mVideoView)';
if (!manager.includes(removeAnchor)) throw new Error('Could not locate WebView fullscreen view removal.');
if (!manager.includes('applyFullscreenSystemUi(mVideoView, false)')) {
  manager = manager.replace(removeAnchor, '                        RNCWebChromeClient.applyFullscreenSystemUi(mVideoView, false);\\n' + removeAnchor);
}

fs.writeFileSync(chromePath, chrome);
fs.writeFileSync(managerPath, manager);
console.log('Patched react-native-webview fullscreen bars for Android 11+ WindowInsetsController.');
