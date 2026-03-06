import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        if let scheme = url.scheme, scheme.starts(with: "testoapp+") {
            if let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
               let jsonParam = components.queryItems?.first(where: { $0.name == "json" })?.value {
                let escapedJson = jsonParam.replacingOccurrences(of: "'", with: "\\'")
                let js = "window.dispatchEvent(new CustomEvent('testo-callback', { detail: '\(escapedJson)' }));"
                if let bridge = (window?.rootViewController as? CAPBridgeViewController)?.bridge {
                    bridge.webView?.evaluateJavaScript(js, completionHandler: nil)
                }
            }
            return true
        }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }
}
