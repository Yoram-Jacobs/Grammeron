import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    private static let launchBackground = UIColor(
        red: 247.0 / 255.0,
        green: 245.0 / 255.0,
        blue: 240.0 / 255.0,
        alpha: 1.0
    )

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }

        if window == nil {
            let bridgeVC = CAPBridgeViewController()
            bridgeVC.view.backgroundColor = Self.launchBackground
            bridgeVC.view.isOpaque = true

            let appWindow = UIWindow(windowScene: windowScene)
            appWindow.backgroundColor = Self.launchBackground
            appWindow.rootViewController = bridgeVC
            appWindow.makeKeyAndVisible()
            window = appWindow
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
