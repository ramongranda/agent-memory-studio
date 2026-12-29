import SwiftUI
import UniformTypeIdentifiers

@main
struct AMKApp: App {
    var body: some Scene {
        WindowGroup { Dashboard() }
    }
}

struct Dashboard: View {
    @State private var report: Report?
    @State private var selection: String? = "overview"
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
                let fresh = try await Task.detached { try Report.read(file) }.value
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
                Button("Ver ejemplo", action: sample).disabled(busy)
            }
            .navigationTitle("AMK")
            .toolbar { importButton }
        } detail: {
            if let report, let page = report.sections.first(where: { $0.id == selection }) {
                SectionView(page: page, date: Date(timeIntervalSince1970: Double(report.at)), example: example)
                    .id(revision.uuidString + page.id)
                    .toolbar { importButton }
            } else {
                ContentUnavailableView("Elige una sección", systemImage: "square.grid.2x2")
            }
        }
        .task { if report == nil && !busy { sample() } }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            switch result {
            case .success(let url): load(url, sample: false)
            case .failure: failed = true
            }
        }
        .alert("No se pudo leer el informe", isPresented: $failed) {
            Button("Cerrar", role: .cancel) {}
        } message: { Text("Elige el archivo JSON generado con Para móvil en el panel de AMK.") }
    }

    private var importButton: some View {
        Button { importing = true } label: { Label("Importar", systemImage: "square.and.arrow.down") }
            .disabled(busy)
    }
}

struct SectionView: View {
    let page: Report.Page
    let date: Date
    let example: Bool
    @State private var query = ""

    var body: some View {
        let entries = page.rows.filter {
            query.isEmpty || $0.label.localizedCaseInsensitiveContains(query)
                || $0.detail.localizedCaseInsensitiveContains(query)
        }
        let content = List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(example ? "Ejemplo" : "Informe importado").font(.headline).foregroundStyle(.tint)
                    Text(date.formatted(date: .abbreviated, time: .shortened)).font(.subheadline)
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
                Text("Solo lectura · Descarga Para móvil en el panel y abre el archivo JSON con Importar.")
                    .foregroundStyle(.secondary)
            }
        }.navigationTitle(page.title)
        if page.rows.count > 5 { content.searchable(text: $query, prompt: "Buscar") }
        else { content }
    }
}
