import GameController
import UIKit
import WebKit

/// Shows the menu full screen, and plays cloud games in a second web view on top of it.
/// Leaving a game destroys that web view, so the stream never keeps running behind the menu.
final class MenuViewController: UIViewController, WKNavigationDelegate, WKUIDelegate,
    WKScriptMessageHandlerWithReply, UIGestureRecognizerDelegate
{
    private let home = URL(string: "https://maxwitanowski.github.io/GameUi/")!
    private let background = UIColor(red: 0.031, green: 0.035, blue: 0.043, alpha: 1)

    private var menu: WKWebView!
    private var player: WKWebView?
    private var poll: Timer?
    private var comboSince: Date?
    private var homeDown = false
    private let status = UILabel()

    // Xbox only streams to Safari, and only when it thinks it was added to the home screen.
    private let standaloneScript = """
    (function () {
      try { Object.defineProperty(Navigator.prototype, 'standalone', { get: function () { return true; }, configurable: true }); } catch (e) {}
      try { Object.defineProperty(navigator, 'standalone', { get: function () { return true; }, configurable: true }); } catch (e) {}
      var mm = window.matchMedia.bind(window);
      window.matchMedia = function (q) {
        var r = mm(q);
        if (/display-mode:\\s*(standalone|fullscreen)/.test(q)) {
          try { Object.defineProperty(r, 'matches', { get: function () { return true; } }); } catch (e) {}
        }
        return r;
      };
    })();
    """

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .allButUpsideDown }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = background

        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "console")
        if let games = localGames() {
            config.userContentController.addUserScript(
                WKUserScript(source: "window.consoleLocalGames = " + games + ";", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        menu = makeWebView(config)
        view.addSubview(menu)

        status.textColor = UIColor(white: 1, alpha: 0.6)
        status.font = .systemFont(ofSize: 15, weight: .medium)
        status.textAlignment = .center
        status.numberOfLines = 0
        status.frame = view.bounds.insetBy(dx: 40, dy: 40)
        status.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        status.isHidden = true
        view.addSubview(status)

        NotificationCenter.default.addObserver(
            self, selector: #selector(controllerConnected(_:)), name: .GCControllerDidConnect, object: nil)
        GCController.controllers().forEach(claimHomeButton)
        NotificationCenter.default.addObserver(
            self, selector: #selector(becameActive), name: UIApplication.didBecomeActiveNotification, object: nil)
        // If the controller's Home button belongs to iOS and leaves the app, the game still ends,
        // so coming back lands on the menu and no stream runs in the background.
        NotificationCenter.default.addObserver(
            self, selector: #selector(leftApp), name: UIApplication.didEnterBackgroundNotification, object: nil)

        poll = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.checkController() }
        menu.load(URLRequest(url: home))
    }

    private func makeWebView(_ config: WKWebViewConfiguration) -> WKWebView {
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = background
        web.scrollView.backgroundColor = background
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.uiDelegate = self
        return web
    }

    // Games listed in Documents/games.json (copied there from a computer) show in the menu
    // without ever being published with it.
    private func localGames() -> String? {
        guard let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              let data = try? Data(contentsOf: folder.appendingPathComponent("games.json")),
              let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]],
              let clean = try? JSONSerialization.data(withJSONObject: list)
        else { return nil }
        return String(data: clean, encoding: .utf8)
    }

    // MARK: - Messages from the menu

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        let body = message.body as? [String: Any]
        if body?["type"] as? String == "homeSettings" {
            replyHandler(openHomeButtonSettings(), nil)
            return
        }
        guard let body,
              body["type"] as? String == "open",
              let text = body["url"] as? String,
              let url = URL(string: text)
        else {
            replyHandler(false, nil)
            return
        }
        if url.scheme == "https" || url.scheme == "http" {
            play(url)
            replyHandler(true, nil)
        } else {
            UIApplication.shared.open(url, options: [:]) { opened in replyHandler(opened, nil) }
        }
    }

    // Opens the iOS setting for what the controller's Home button does inside an app (iOS 27).
    // Looked up by name, so the app still builds against an older SDK.
    private func openHomeButtonSettings() -> Bool {
        guard let type = NSClassFromString("GCControllerHomeButtonSettingsManager") as? NSObject.Type else { return false }
        let manager = type.init()
        let selector = NSSelectorFromString("openControllerHomeButtonSettingsForActivity:error:")
        guard manager.responds(to: selector), let imp = manager.method(for: selector) else { return false }
        typealias Open = @convention(c) (AnyObject, Selector, Int, AutoreleasingUnsafeMutablePointer<NSError?>?) -> Bool
        return unsafeBitCast(imp, to: Open.self)(manager, selector, 0, nil)
    }

    // MARK: - Playing a cloud game

    private func play(_ url: URL) {
        closePlayer(notify: false)

        let config = WKWebViewConfiguration()
        let version = UIDevice.current.systemVersion.split(separator: ".").prefix(2).joined(separator: ".")
        config.applicationNameForUserAgent = "Version/\(version) Mobile/15E148 Safari/604.1"
        config.userContentController.addUserScript(
            WKUserScript(source: standaloneScript, injectionTime: .atDocumentStart, forMainFrameOnly: false))

        let web = makeWebView(config)
        web.backgroundColor = .black
        web.scrollView.backgroundColor = .black
        // Sign-in can wander off to a terms page; swiping from the left edge goes back.
        web.allowsBackForwardNavigationGestures = true

        // Fallback for when no controller is attached: hold three fingers on the screen.
        let hold = UILongPressGestureRecognizer(target: self, action: #selector(heldThreeFingers(_:)))
        hold.numberOfTouchesRequired = 3
        hold.minimumPressDuration = 0.8
        hold.delegate = self
        web.addGestureRecognizer(hold)

        view.insertSubview(web, aboveSubview: menu)
        menu.isHidden = true
        player = web
        web.load(URLRequest(url: url))

        comboSince = nil
    }

    private func closePlayer(notify: Bool = true) {
        guard let web = player else { return }
        player = nil
        web.navigationDelegate = nil
        web.uiDelegate = nil
        web.stopLoading()
        web.pauseAllMediaPlayback(completionHandler: nil)
        web.loadHTMLString("", baseURL: nil)
        web.removeFromSuperview()
        menu.isHidden = false
        if notify {
            menu.evaluateJavaScript("window.dispatchEvent(new Event('console:return'))", completionHandler: nil)
        }
    }

    // The Home button leaves the game, or takes the menu back to its Home tab. iOS can keep
    // Home for itself, so in a cloud game the capture button, or holding both sticks in, or
    // holding Menu and View together, leaves too.
    private func checkController() {
        var homeHeldNow = false
        for controller in GCController.controllers() {
            claimHomeButton(controller)
            guard let pad = controller.extendedGamepad else { continue }
            let buttons = controller.physicalInputProfile.buttons
            let homeHeld = pad.buttonHome?.isPressed == true
                || buttons.contains { $0.key.localizedCaseInsensitiveContains("home") && $0.value.isPressed }
                || (player != nil && buttons.contains { $0.key.localizedCaseInsensitiveContains("share") && $0.value.isPressed })
            if homeHeld {
                homeHeldNow = true
                continue
            }
            let sticks = pad.leftThumbstickButton?.isPressed == true && pad.rightThumbstickButton?.isPressed == true
            if player != nil, sticks || (pad.buttonMenu.isPressed && pad.buttonOptions?.isPressed == true) {
                if let since = comboSince {
                    if Date().timeIntervalSince(since) >= 0.6 {
                        closePlayer()
                        return
                    }
                } else {
                    comboSince = Date()
                }
                return
            }
        }
        comboSince = nil
        if homeHeldNow, !homeDown {
            if player != nil {
                closePlayer()
            } else {
                menu.evaluateJavaScript("window.dispatchEvent(new Event('console:home'))", completionHandler: nil)
            }
        }
        homeDown = homeHeldNow
    }

    private func claimHomeButton(_ controller: GCController) {
        // iOS opens its Games overlay from Home (and sometimes other buttons) unless the app claims them.
        for element in controller.physicalInputProfile.allElements
        where element.isBoundToSystemGesture && element.preferredSystemGestureState != .disabled {
            element.preferredSystemGestureState = .disabled
        }
        if let home = controller.extendedGamepad?.buttonHome, home.preferredSystemGestureState != .disabled {
            home.preferredSystemGestureState = .disabled
        }
    }

    @objc private func controllerConnected(_ note: Notification) {
        if let controller = note.object as? GCController { claimHomeButton(controller) }
    }

    @objc private func becameActive() {
        GCController.controllers().forEach(claimHomeButton)
    }

    @objc private func leftApp() {
        closePlayer()
    }

    @objc private func heldThreeFingers(_ gesture: UILongPressGestureRecognizer) {
        if gesture.state == .began { closePlayer() }
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        true
    }

    // MARK: - Navigation

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        let web = url.scheme == "https" || url.scheme == "http" || url.scheme == "about" || url.scheme == "blob"
        if webView === menu {
            // The menu stays on its own pages; anything else is an app link.
            if web, navigationAction.targetFrame?.isMainFrame == false || url.host == home.host || url.scheme == "about" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
        } else {
            decisionHandler(web ? .allow : .cancel)
        }
    }

    // Sign-in pages that ask for a new window open in the same one.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        decisionHandler(.deny)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === menu { status.isHidden = true }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView === menu {
            status.text = "No connection. Trying again…"
            status.isHidden = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
                guard let self = self else { return }
                self.menu.load(URLRequest(url: self.home))
            }
        } else if (error as NSError).code != NSURLErrorCancelled {
            closePlayer()
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === menu {
            menu.load(URLRequest(url: home))
        } else {
            closePlayer()
        }
    }
}
