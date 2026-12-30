# Native report readers

The Android app uses Kotlin and Jetpack Compose (API 26+). The iPhone and iPad app uses SwiftUI (iOS 17+). Both open the same offline snapshot. The Rust exporter and the two apps run without Python.

## Local notifications

Open **Notificaciones** in the sections menu. Select **Solo fallos** or **Todos los avisos** to request system permission. Delivery starts disabled. Quiet hours use the device clock, default to 22:00–07:00 and can cross midnight. Equal hours disable silence. The history keeps up to 100 observed events even when banners are muted. **Borrar historial** clears the local copy. An active incident can appear again on a new connection.

While connected in the foreground, the first report establishes a baseline. Each later poll can produce one local banner for new matching events. No background service or push provider is involved. Importing files or opening a review session never generates alerts. Each device stores its own preferences and event codes with timestamps. The pairing credential, note text and review subjects stay out of this history.

Live reports may include an optional `alerts` array with up to 128 groups. Each group carries `agent`, `kind`, `status`, `updated` (Unix seconds) and `count`. Readers validate known codes and derive visible messages locally. A missing field on an older server means no alert feed.

## Read a saved report

1. Open the local dashboard and select **Para móvil**. The browser saves `AMK-movil.json` from `/movil.json`.
2. Transfer the file privately to the device. Keep the dashboard bound to loopback.
3. Choose **Importar** and select the JSON document. Check **Informe importado** and the timestamp. Open **Skills** to search the catalog.
4. To update the data, export and import again. **Ver ejemplo** restores the bundled sample.

The readers keep the current report in memory. The original download and any transferred copies remain in the file system until you remove them. The file can include skill names, descriptions and benchmark results. Review it before sharing. Scoped note filenames, private patterns, pilot counts and detailed audit findings stay out of the export. Use [pairing](LIVE.md#pair-an-android-or-ios-reader) for live updates or a separate [review session](LIVE.md#request-one-decision) to send one decision.

## Compatibility

The [Rust exporter](crates/server/src/mobile.rs) produces `amk.mobile.v1`. Both readers test against the [shared example](contracts/mobile-v1/example.json). Keep its section IDs and order stable within v1. For a breaking change, update both readers before switching the exporter.

- The JSON document is limited to 1 MiB. The root contains `schema`, `at` (Unix seconds) and `sections`.
- Each section has an ID, title, source and up to 500 rows.
- Each row has a label, detail and an optional integer percentage from 0 to 100. Text fields must be nonblank and at most 4096 UTF-16 code units.

## Build and verify

Run each block from the Studio repository root. Android requires JDK 21, Gradle 8.11.1 and Android SDK 35.

```sh
cd apps/android
gradle :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

On macOS with Xcode, an iOS simulator runtime and [XcodeGen 2.49.1](https://github.com/yonaskolb/XcodeGen) installed, run the following.

```sh
cd apps/ios
swiftc Sources/Report.swift Tests/main.swift -o /tmp/amk-check-report
/tmp/amk-check-report
xcodegen generate
xcodebuild -project AMK.xcodeproj -scheme AMK -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath DerivedData \
  CODE_SIGNING_ALLOWED=NO build
```

Open the generated project in Xcode to select a simulator or configure development signing for a device. The [mobile workflow](.github/workflows/mobile.yml) produces a debug APK and a simulator build for testing. Store distribution requires separate signing.
