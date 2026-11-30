/**
 * iOS scene life cycle — iOS 27 stops apps at launch that don't adopt it.
 *
 * Seen 30 Nov 2026: Mercon Operator build 165 and the Linaul Operator crashed the moment they opened on
 * iOS 27.2.1 (TestFlight crash: EXC_BREAKPOINT in UIKit
 * `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`), the same builds that worked on iOS 26.
 *
 * Expo 57 ships the scene delegate (`ExpoAppSceneDelegate`: makes the window from the scene, starts
 * React Native in it, forwards links / user activities / life-cycle events to the AppDelegate) but its
 * project template still starts React Native the old way. Every build regenerates ios/ with
 * `expo prebuild --clean`, so this plugin adopts the scene life cycle there:
 *   - Info.plist: one window scene whose delegate is `SceneDelegate`;
 *   - AppDelegate.swift: provides the React Native factory to the scene delegate
 *     (`ExpoReactNativeFactoryProvider`) instead of making its own window, and declares
 *     `class SceneDelegate: ExpoAppSceneDelegate {}`.
 * It fails the build loudly if the template changed shape (better than shipping an app that crashes).
 * Drop it once Expo's template does this itself.
 */
const { withAppDelegate, withInfoPlist } = require('@expo/config-plugins');

const START_BLOCK = /\n#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n\s*factory\.startReactNative\([\s\S]*?\)\n#endif\n/;

function adoptScenes(src) {
  if (src.includes('class SceneDelegate: ExpoAppSceneDelegate')) return src; // already done
  const decl = 'class AppDelegate: ExpoAppDelegate {';
  if (!src.includes(decl) || !START_BLOCK.test(src)) {
    throw new Error('with-scene-lifecycle: AppDelegate.swift no longer looks like the Expo 57 template; update shared/tooling/with-scene-lifecycle.js');
  }
  return src
    .replace(decl, 'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {')
    // The scene delegate makes the window and starts React Native in it (iOS 27 scene life cycle).
    .replace(START_BLOCK, '\n    // The window and React Native start in SceneDelegate (scene life cycle, required by iOS 27).\n')
    .concat('\n/// Window scene delegate (Info.plist UIApplicationSceneManifest): starts React Native in the scene.\nclass SceneDelegate: ExpoAppSceneDelegate {}\n');
}

module.exports = function withSceneLifecycle(config) {
  config = withInfoPlist(config, (mod) => {
    mod.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return mod;
  });
  return withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== 'swift') throw new Error('with-scene-lifecycle: expected a Swift AppDelegate');
    mod.modResults.contents = adoptScenes(mod.modResults.contents);
    return mod;
  });
};

module.exports.adoptScenes = adoptScenes;
