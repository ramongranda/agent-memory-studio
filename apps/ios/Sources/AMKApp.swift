import SwiftUI
import UniformTypeIdentifiers

@main
struct AMKApp: App {
    @UIApplicationDelegateAdaptor(PushDelegate.self) private var push
    var body: some Scene {
        WindowGroup { Dashboard().environmentObject(push) }
    }
}

struct Dashboard: View {
    @EnvironmentObject private var push: PushDelegate
    @State private var report: Report?
    @StateObject private var alerts = AlertStore()
    @State private var showingAlerts = false
    @State private var selection: String? = "overview"
    @Environment(\.scenePhase) private var phase
    @State private var pair: Pairing?
    @State private var pending: Report.Review?
    @State private var choosing = false
    @State private var scanning = false
    @State private var qrFailed = false
    @State private var connecting = false
    @State private var status = ""
    @State private var importing = false
    @State private var example = true
    @State private var failed = false
    @State private var busy = false
    @State private var revision = UUID()
    private let icons = ["square.grid.2x2", "internaldrive", "square.stack.3d.up", "lightbulb",
                         "person.2", "scope", "chart.bar", "checkmark.shield"]

    private func load(_ file: URL?, sample: Bool) {
        guard let file else { failed = true; return }
        busy = true
        Task { @MainActor in
            defer { busy = false }
            do {
                if connecting && !sample {
                    let config = try await Task.detached { try Pairing.read(file) }.value
                    pair = config
                    revision = UUID()
                    status = "Conectando…"
                    return
                }
                let fresh = try await Task.detached { try Report.read(file) }.value
                pair = nil
                status = ""
                report = fresh
                example = sample
                revision = UUID()
                selection = "overview"
            } catch { failed = true }
        }
    }

    private func sample() {
        load(Bundle.main.url(forResource: "example", withExtension: "json"), sample: true)
    }

    var body: some View {
        NavigationSplitView {
            List(selection: $selection) {
                if let report {
                    ForEach(Array(report.sections.enumerated()), id: \.element.id) { index, page in
                        NavigationLink(value: page.id) { Label(page.title, systemImage: icons[index]) }
                    }
                }
                Button { showingAlerts = true } label: { Label("Notificaciones", systemImage: "bell") }
                Button("Ver ejemplo", action: sample).disabled(busy)
            }
            .navigationTitle("AMK")
            .toolbar { importButton }
        } detail: {
            if let report, let page = report.sections.first(where: { $0.id == selection }) {
                SectionView(page: page, date: Date(timeIntervalSince1970: Double(report.at)), example: example, status: status)
                    .id(revision.uuidString + page.id)
                    .toolbar { importButton }
            } else {
                ContentUnavailableView("Elige una sección", systemImage: "square.grid.2x2")
            }
        }
        .task { if report == nil && !busy { sample() } }
        .task(id: phase == .active ? revision : nil) {
            guard phase == .active, let pair else { return }
            let session = URLSession(configuration: .ephemeral, delegate: StudioTrust(pair.certificate), delegateQueue: nil)
            defer { session.invalidateAndCancel() }
            var initial = true
            while !Task.isCancelled {
                guard Date().timeIntervalSince1970 < Double(pair.expires) else {
                    status = "Conexión caducada"
                    self.pair = nil
                    return
                }
                do {
                    let fresh = try await pair.fetch(session)
                    guard !Task.isCancelled else { return }
                    report = fresh
                    if pair.review == true { pending = fresh.review }
                    else {
                        alerts.receive(fresh.alerts ?? [], initial: initial)
                        initial = false
                    }
                    example = false
                    status = "En directo"
                } catch {
                    guard !Task.isCancelled else { return }
                    status = "Sin conexión · Reintentando"
                }
                try? await Task.sleep(for: .seconds(5))
            }
        }
        .onChange(of: pair?.token) { _,_ in push.stop() }
        .onChange(of: [alerts.mode,alerts.start,alerts.end]) { _,_ in push.update() }
        .sheet(isPresented: $showingAlerts) { AlertSettings(store: alerts, pair: pair).environmentObject(push) }
        .sheet(item: $pending) { request in
            if let pair {
                ReviewSheet(request: request, pair: pair) { result in
                    pending = nil
                    self.pair = nil
                    status = result
                    revision = UUID()
                }
                .interactiveDismissDisabled()
            }
        }
        .confirmationDialog("Vincular con Studio", isPresented: $choosing, titleVisibility: .visible) {
            Button("Escanear QR") { scanning = true }
            Button("Usar archivo") { connecting = true; importing = true }
            Button("Cancelar", role: .cancel) {}
        } message: { Text("Escanea solo el código de tu propio panel.") }
        .fullScreenCover(isPresented: $scanning) {
            StudioScanner { text in
                scanning = false
                busy = true
                Task { @MainActor in
                    defer { busy = false }
                    do {
                        pair = try await Pairing.redeem(text)
                        revision = UUID()
                        status = "Conectando…"
                    } catch { qrFailed = true }
                }
            }
        }
        .alert("No se pudo vincular", isPresented: $qrFailed) {
            Button("Cerrar", role: .cancel) {}
        } message: { Text("Comprueba la red y genera otro QR.") }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            switch result {
            case .success(let url): load(url, sample: false)
            case .failure: failed = true
            }
        }
        .alert("No se pudo leer el informe", isPresented: $failed) {
            Button("Cerrar", role: .cancel) {}
        } message: { Text("Elige el JSON de conexión o el informe de Studio según la opción seleccionada.") }
    }

    private var importButton: some View {
        HStack {
            Button(pair == nil ? "Conectar" : "Desconectar") {
                if pair == nil { choosing = true }
                else { pair = nil; revision = UUID(); status = "Desconectado" }
            }
            Button { connecting = false; importing = true } label: {
                Label("Importar", systemImage: "square.and.arrow.down")
            }
        }.disabled(busy)
    }
}

struct SectionView: View {
    let page: Report.Page
    let date: Date
    let example: Bool
    let status: String
    @State private var query = ""

    var body: some View {
        let entries = page.rows.filter {
            query.isEmpty || $0.label.localizedCaseInsensitiveContains(query)
                || $0.detail.localizedCaseInsensitiveContains(query)
        }
        let content = List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(status.isEmpty ? (example ? "Ejemplo" : "Informe importado") : ((example ? "Ejemplo · " : "") + status)).font(.headline).foregroundStyle(.tint)
                    Text(date.formatted(date: .abbreviated, time: .standard)).font(.subheadline)
                    Text(page.source).foregroundStyle(.secondary)
                }.padding(.vertical, 8)
            }
            Section {
                if entries.isEmpty { Text(query.isEmpty ? "Sin medición" : "Sin coincidencias") }
                ForEach(entries.indices, id: \.self) { i in
                    let row = entries[i]
                    VStack(alignment: .leading, spacing: 8) {
                        Text(row.label).font(.headline)
                        Text(row.detail).font(.body)
                        if let value = row.percent {
                            ProgressView(value: Double(value), total: 100).accessibilityLabel(row.label)
                        }
                    }.padding(.vertical, 8)
                }
            }
            if page.id == "overview" {
                Text("Solo lectura · Conectar abre un enlace temporal de Studio. Importar abre un informe guardado.")
                    .foregroundStyle(.secondary)
            }
        }.navigationTitle(page.title)
        if page.rows.count > 5 { content.searchable(text: $query, prompt: "Buscar") }
        else { content }
    }
}

struct ReviewSheet: View {
    let request: Report.Review
    let pair: Pairing
    let finish: (String) -> Void
    @State private var choice: Bool?
    @State private var sending = false
    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Text("Solicitud de Studio").font(.title2.bold())
                Text(request.subject)
                if let value = choice {
                    Text(value ? "¿Confirmas la aprobación?" : "¿Confirmas el rechazo?")
                    Button("Confirmar") {
                        sending = true
                        Task {
                            do {
                                try await pair.decide(request, approve: value)
                                finish(value ? "Aprobada" : "Rechazada")
                            } catch { finish("Respuesta sin confirmar · Revisa el equipo de origen") }
                        }
                    }.buttonStyle(.borderedProminent)
                    Button("Volver") { choice = nil }
                } else {
                    Button("Aprobar") { choice = true }.buttonStyle(.borderedProminent)
                    Button("Rechazar", role: .destructive) { choice = false }
                }
                Button("Desconectar") { finish("Desconectado") }
            }.padding(24).disabled(sending)
        }
    }
}
