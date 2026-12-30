import UIKit
import UserNotifications
import Combine

extension Pairing {
    var supportsAPNs: Bool { review != true && push?.contains("apns") == true }

    func subscribe(device: String, mode: Int, start: Int, end: Int) async throws {
        guard supportsAPNs, let url = URL(string: "https://\(host):\(port)/v1/push")
            else { throw Report.Failure.invalid }
        let session = URLSession(configuration: .ephemeral, delegate: StudioTrust(certificate), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url, timeoutInterval: 6)
        request.httpMethod = "POST"
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "platform":"apns", "token":device, "mode":mode, "from":start, "until":end,
            "offset":TimeZone.current.secondsFromGMT()/60
        ] as [String:Any])
        let (_,response) = try await session.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 204 else { throw Report.Failure.invalid }
    }
}

@MainActor
final class PushDelegate: NSObject, UIApplicationDelegate, ObservableObject {
    @Published private(set) var message = ""
    @Published private(set) var active = false
    private var pair: Pairing?
    private weak var store: AlertStore?
    private var device: String?
    private var operation: Task<Void,Never>?
    private var revision = UUID()

    func activate(_ pair: Pairing, _ store: AlertStore) {
        guard pair.supportsAPNs, store.mode > 0 else { return }
        self.pair = pair
        self.store = store
        active = true
        message = "Registrando dispositivo…"
        UIApplication.shared.registerForRemoteNotifications()
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        guard active else { return }
        device = token.map { String(format: "%02x", $0) }.joined()
        update()
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        guard active else { return }
        stop()
        message = "Apple no ha registrado el dispositivo. Revisa la firma y los permisos."
    }

    func update() {
        guard active, let store else { return }
        if store.mode == 0 { stop(); return }
        send(mode:store.mode, start:store.start, end:store.end)
    }

    func stop() {
        guard active else { return }
        active = false
        message = ""
        send(mode:0, start:0, end:0)
        pair = nil
        device = nil
    }

    private func send(mode: Int, start: Int, end: Int) {
        guard let pair, let device else { return }
        let previous = operation
        revision = UUID()
        let current = revision
        operation = Task {
            await previous?.value
            do {
                try await pair.subscribe(device:device, mode:mode, start:start, end:end)
                if revision == current { message = mode == 0 ? "" : "Avisos de Apple activos durante esta conexión." }
            } catch {
                if revision == current {
                    message = "Cambio sin confirmar. Detén el emparejamiento en Studio para cancelar los avisos."
                }
            }
        }
    }
}
