import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    var pendingTestoData: String?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        if let data = pendingTestoData {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
                self?.deliverTestoData(data)
                self?.pendingTestoData = nil
            }
        }
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        if let scheme = url.scheme, scheme.starts(with: "testoapp+") {
            if let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
               let jsonParam = components.queryItems?.first(where: { $0.name == "json" })?.value {
                pendingTestoData = jsonParam
                deliverTestoData(jsonParam)
            }
            return true
        }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func deliverTestoData(_ data: String) {
        guard let vc = window?.rootViewController as? CAPBridgeViewController,
              let webView = vc.bridge?.webView else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                self?.deliverTestoData(data)
            }
            return
        }

        let escapedData = data.replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
            .replacingOccurrences(of: "\n", with: "\\n")

        let js = """
        (function() {
            console.log('[HVAC Pro Native] Testo callback received, length: ' + '\(data.count)');
            if (window.__testoCallbackReady) {
                window.dispatchEvent(new CustomEvent('testo-callback', { detail: '\(escapedData)' }));
            } else {
                window.__pendingTestoData = '\(escapedData)';
                setTimeout(function() {
                    window.dispatchEvent(new CustomEvent('testo-callback', { detail: '\(escapedData)' }));
                }, 2000);
            }
        })();
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
