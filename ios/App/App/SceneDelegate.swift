import UIKit
import Capacitor
import WebKit  // v64: webView.evaluateJavaScript（AppDelegate から移した時に一緒に持ってきた）

// v99: UIScene の起動の作法（Capacitor 8.6.3 の雛形＋v64 の Quick Action）。
// iOS 27 の SDK でビルドしたアプリは UIScene が無いと起動した瞬間に UIKit が落とす
// （兄弟アプリ tsubuyaki の v6 が実機で落ちた: UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption）。
// Info.plist の UIApplicationSceneManifest・AppDelegate の configurationForConnecting と3点で組。消さない（tests/ios.test.js が縛る）。
//
// 🚨 UIScene に移ると、AppDelegate の次の口は**呼ばれなくなる**（黙って呼ばれない＝v16 と同じ形の沈黙）:
//   - didFinishLaunchingWithOptions の launchOptions[.shortcutItem] → ここの connectionOptions.shortcutItem
//   - application(_:performActionFor:completionHandler:)         → ここの windowScene(_:performActionFor:completionHandler:)
//   - applicationDidBecomeActive                                  → ここの sceneDidBecomeActive
//   - application(_:open:options:) / continue userActivity        → ここの scene(_:openURLContexts:) / scene(_:continue:)
//   window もこちらが持つ（AppDelegate の window は nil のまま）。
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    // v64: ホーム画面の長押し（iOS の Quick Action）で「リスト」を開く。
    // 起動直後は WebView が index.html を実行し終えておらず window.__vcQuickAction が未定義なので、
    // 定義されて受理（true）を返すまで数回リトライして届ける（v31 の起動リトライと同じ発想）。cold/warm 両対応。
    // plugin を新設せず SceneDelegate から webView へ直接届ける＝Package.swift / package.json を触らない。
    private var pendingShortcut: String?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)

        // cold start: 長押しから起動された場合、ここに shortcutItem が渡る（このとき performActionFor は呼ばれない）。
        // 実際の配信は sceneDidBecomeActive（webView が整ってから）に任せる。
        if let item = connectionOptions.shortcutItem {
            pendingShortcut = item.type
        }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        // warm/background: アプリが既に起動している時に長押し → ここに来る。
        pendingShortcut = shortcutItem.type
        deliverPendingShortcut(attempt: 0)
        completionHandler(true)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        // v64: cold start で willConnectTo に載せた Quick Action をここで届ける（nil の時は即 return＝通常起動は無害）。
        deliverPendingShortcut(attempt: 0)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    // v64: 保留中の Quick Action を WebView に届ける。届く（window.__vcQuickAction が true を返す）まで 0.3s 間隔でリトライ。
    private func deliverPendingShortcut(attempt: Int) {
        guard let type = pendingShortcut else { return }
        // 「リストを開く」だけを扱う。未知の type は黙って捨てる（害がない・将来 type を増やす時ここに足す）。
        guard type.hasSuffix(".list") else { pendingShortcut = nil; return }
        // 0.3s×15 ≒ 4.5s で諦める（起動が極端に遅い時の保険＝永久ループにしない）。
        guard attempt < 15 else { pendingShortcut = nil; return }
        guard let vc = window?.rootViewController as? CAPBridgeViewController,
              let webView = vc.bridge?.webView else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                self?.deliverPendingShortcut(attempt: attempt + 1)
            }
            return
        }
        let js = "(typeof window.__vcQuickAction==='function') ? (window.__vcQuickAction('list'), true) : false"
        webView.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self = self else { return }
            if (result as? Bool) == true {
                self.pendingShortcut = nil  // 届いた
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                    self?.deliverPendingShortcut(attempt: attempt + 1)
                }
            }
        }
    }
}
