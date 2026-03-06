import UIKit
import WebKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    var pendingTestoData: String?
    var messageHandlerAdded = false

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
        setupMessageHandlers()

        if let data = pendingTestoData {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
                self?.deliverTestoData(data)
                self?.pendingTestoData = nil
            }
        }
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    func setupMessageHandlers() {
        guard !messageHandlerAdded,
              let vc = window?.rootViewController as? CAPBridgeViewController,
              let webView = vc.bridge?.webView else {
            if !messageHandlerAdded {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                    self?.setupMessageHandlers()
                }
            }
            return
        }

        messageHandlerAdded = true
        let handler = TestoMessageHandler()
        webView.configuration.userContentController.add(handler, name: "launchTesto")
        webView.configuration.userContentController.add(handler, name: "testoLog")

        let js = """
        window.__launchTestoNative = function(url) {
            window.webkit.messageHandlers.launchTesto.postMessage(url);
        };
        window.__testoNativeLog = function(msg) {
            window.webkit.messageHandlers.testoLog.postMessage(msg);
        };
        window.__nativeBridgeReady = true;
        console.log('[HVAC Pro] Native bridge ready');
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        let urlString = url.absoluteString
        NSLog("[HVAC Pro] Received URL: %@", urlString)

        if let scheme = url.scheme, scheme.starts(with: "testoapp") {
            var jsonData: String? = nil

            if let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
               let jsonParam = components.queryItems?.first(where: { $0.name == "json" })?.value {
                jsonData = jsonParam
            }

            if jsonData == nil {
                let fullStr = urlString
                if let range = fullStr.range(of: "json=") {
                    jsonData = String(fullStr[range.upperBound...])
                }
            }

            if let data = jsonData {
                NSLog("[HVAC Pro] Got Testo JSON data, length: %d", data.count)
                pendingTestoData = data
                deliverTestoData(data)
            } else {
                NSLog("[HVAC Pro] Testo URL but no json param found")
                NSLog("[HVAC Pro] URL components: %@", urlString)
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

        let escapedData = data
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
            .replacingOccurrences(of: "\n", with: "\\n")
            .replacingOccurrences(of: "\r", with: "")

        let js = """
        (function() {
            console.log('[HVAC Pro Native] Delivering Testo data, length: \(data.count)');
            window.__pendingTestoData = '\(escapedData)';
            window.dispatchEvent(new CustomEvent('testo-callback', { detail: '\(escapedData)' }));
            setTimeout(function() {
                if (window.__pendingTestoData) {
                    window.dispatchEvent(new CustomEvent('testo-callback', { detail: window.__pendingTestoData }));
                }
            }, 3000);
        })();
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}

class TestoMessageHandler: NSObject, WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "launchTesto" {
            if let urlString = message.body as? String, let url = URL(string: urlString) {
                NSLog("[HVAC Pro] Launching Testo via native: %@", urlString)
                UIApplication.shared.open(url, options: [:]) { success in
                    NSLog("[HVAC Pro] Testo launch result: %@", success ? "SUCCESS" : "FAILED")
                    if !success {
                        if let vc = UIApplication.shared.windows.first?.rootViewController as? CAPBridgeViewController,
                           let webView = vc.bridge?.webView {
                            let js = "window.dispatchEvent(new CustomEvent('testo-launch-failed'));"
                            webView.evaluateJavaScript(js, completionHandler: nil)
                        }
                    }
                }
            }
        } else if message.name == "testoLog" {
            if let msg = message.body as? String {
                NSLog("[HVAC Pro JS] %@", msg)
            }
        }
    }
}
