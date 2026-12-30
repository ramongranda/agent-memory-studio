import SwiftUI
import AVFoundation
import VisionKit

struct StudioScanner: View {
    @Environment(\.dismiss) private var dismiss
    @State private var available: Bool?
    let scanned: (String) -> Void

    var body: some View {
        NavigationStack {
            Group {
                if available == true {
                    Camera(scanned: scanned, failed: { available = false })
                } else if available == false {
                    Text("Cámara no disponible. Revisa los permisos o elige Usar archivo.").padding()
                } else {
                    ProgressView()
                }
            }
            .navigationTitle("Escanea el QR de Studio")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Cancelar") { dismiss() } }
        }
        .task {
            guard DataScannerViewController.isSupported else { available = false; return }
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            available = granted && DataScannerViewController.isAvailable
        }
    }
}

private struct Camera: UIViewControllerRepresentable {
    let scanned: (String) -> Void
    let failed: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let camera = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                               qualityLevel: .accurate, recognizesMultipleItems: false)
        camera.delegate = context.coordinator
        Task { @MainActor in
            guard camera.delegate != nil else { return }
            do { try camera.startScanning() } catch { failed() }
        }
        return camera
    }

    func updateUIViewController(_ camera: DataScannerViewController, context: Context) {}

    static func dismantleUIViewController(_ camera: DataScannerViewController, coordinator: Coordinator) {
        camera.delegate = nil
        camera.stopScanning()
    }

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let parent: Camera
        init(_ parent: Camera) { self.parent = parent }

        func dataScanner(_ scanner: DataScannerViewController, didAdd addedItems: [RecognizedItem],
                         allItems: [RecognizedItem]) {
            for case .barcode(let code) in addedItems {
                guard let text = code.payloadStringValue else { continue }
                scanner.delegate = nil
                scanner.stopScanning()
                parent.scanned(text)
                return
            }
        }

        func dataScanner(_ scanner: DataScannerViewController,
                         becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            parent.failed()
        }
    }
}
