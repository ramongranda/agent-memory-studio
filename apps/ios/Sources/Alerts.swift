import SwiftUI
import UserNotifications

final class BannerDelegate: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list])
    }
}

@MainActor
final class AlertStore: ObservableObject {
    private let delegate = BannerDelegate()
    private let center = UNUserNotificationCenter.current()
    private let defaults = UserDefaults.standard
    private var previous = Set<String>()
    @Published var history: [StudioAlert] = []
    @Published var denied = false
    @Published var mode = 0 { didSet { defaults.set(mode, forKey: "alertMode") } }
    @Published var start = 22 { didSet { defaults.set(start, forKey: "alertStart") } }
    @Published var end = 7 { didSet { defaults.set(end, forKey: "alertEnd") } }

    init() {
        center.delegate = delegate
        mode = defaults.integer(forKey: "alertMode")
        start = defaults.object(forKey: "alertStart") as? Int ?? 22
        end = defaults.object(forKey: "alertEnd") as? Int ?? 7
        if let data = defaults.data(forKey: "alertHistory"),
           let rows = try? JSONDecoder().decode([StudioAlert].self, from: data) {
            history = Array(rows.filter { $0.valid }.prefix(100))
        }
    }

    func choose(_ value: Int) {
        mode = value
        denied = false
        guard value != 0 else { return }
        Task {
            let allowed = (try? await center.requestAuthorization(options: [.alert])) ?? false
            if !allowed && mode != 0 { mode = 0; denied = true }
        }
    }

    func clear() {
        history = []
        defaults.removeObject(forKey: "alertHistory")
        center.removeAllDeliveredNotifications()
    }

    func receive(_ rows: [StudioAlert], initial: Bool) {
        var known = previous.union(history.map { $0.id })
        let fresh = rows.filter { known.insert($0.id).inserted }
        previous = Set(rows.map { $0.id })
        guard !fresh.isEmpty else { return }
        history = Array((fresh + history).sorted { $0.updated > $1.updated }.prefix(100))
        defaults.set(try? JSONEncoder().encode(history), forKey: "alertHistory")
        let hour = Calendar.current.component(.hour, from: Date())
        guard !initial, let alert = fresh.first(where: {
            $0.allowed(mode: mode, start: start, end: end, hour: hour)
        }) else { return }
        let content = UNMutableNotificationContent()
        content.title = "Agent Memory Studio"
        content.body = alert.label
        center.add(UNNotificationRequest(identifier: "activity", content: content, trigger: nil),
                   withCompletionHandler: nil)
    }
}

struct AlertSettings: View {
    @ObservedObject var store: AlertStore
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Prioridad", selection: Binding(get: { store.mode }, set: store.choose)) {
                        Text("Desactivados").tag(0)
                        Text("Solo fallos").tag(1)
                        Text("Todos los avisos").tag(2)
                    }
                    if store.denied { Text("Permiso denegado. Revisa los ajustes del sistema.") }
                } footer: { Text("Avisos locales durante la conexión en primer plano.") }
                Section {
                    Picker("Desde", selection: $store.start) {
                        ForEach(0..<24, id: \.self) { Text("\($0):00").tag($0) }
                    }
                    Picker("Hasta", selection: $store.end) {
                        ForEach(0..<24, id: \.self) { Text("\($0):00").tag($0) }
                    }
                } header: { Text("Silencio local") } footer: { Text("Horas iguales desactivan el silencio.") }
                Section("Historial") {
                    Button("Borrar historial", role: .destructive, action: store.clear)
                    ForEach(store.history) { row in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(row.label + " · " + row.agent)
                            Text(Date(timeIntervalSince1970: Double(row.updated)).formatted())
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationTitle("Notificaciones")
            .toolbar { Button("Cerrar") { dismiss() } }
        }
    }
}
