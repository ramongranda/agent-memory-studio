# Native report readers

The Android app uses Kotlin and Jetpack Compose (API 26+). The iPhone and iPad app uses SwiftUI (iOS 17+). Both open the same offline snapshot. The Rust exporter and the two apps run without Python.

## Live connection

[Scan the panel QR](LIVE.md#scan-a-qr-code) with the in-app reader. Android uses ZXing locally. iOS uses VisionKit on supported devices. If the camera is unavailable, choose **Conectar → Usar archivo**. Check that the device clocks are correct and both devices can communicate on the private network. The desktop firewall must allow the temporary port from the trusted device.

## Background alerts

Start a [one-hour pairing session](LIVE.md#pair-an-android-or-ios-reader), choose **Conectar** and enable a priority in **Notificaciones**. Background delivery is opt-in per pairing. The workstation must remain awake with the panel server or pair command running. Review sessions and imports never register a device.

| Option | How to enable it | Delivery conditions |
| --- | --- | --- |
| Android local | **Mantener conexión local** | A visible data sync service polls the pinned connection every five seconds. It can continue after dismissal from Recents while Android keeps the process alive. No provider account is needed. |
| Android remote | **Permitir envío genérico por Google** | Requires a Firebase-enabled build, Google Play services and an FCM-enabled pairing. |
| iOS remote | **Permitir envío genérico por Apple** | Requires a signed build with Push Notifications enabled for the bundle ID and an APNs-enabled pairing. |

Use **Detener** in the Android ongoing notification to end local polling. The local service does not restart after process death or reboot. Network restrictions, battery management, system permissions and force stops can prevent delivery. A remote banner contains a fixed prompt to open Studio. Reconnect for details if the app no longer holds the session. There is no remote backfill.

### Optional provider setup

The default build works locally. Keep provider keys on the workstation outside repositories. Set the following variables only in the environment of the panel server or pair command. Use absolute paths to regular files, restrict their permissions and start a fresh session after changing them.

- **Apple**. Enable [Push Notifications](https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns) for `io.github.ramongranda.amk` in the signing team. Use a matching provisioning profile and the included `Push.entitlements`. Set `STUDIO_APNS_KEY` to the APNs signing key file (.p8), `STUDIO_APNS_KID` to the key ID, `STUDIO_APNS_TEAM` to the team ID and `STUDIO_APNS_ENV` to `sandbox` or `production`. The Xcode build setting `STUDIO_APS_ENVIRONMENT` defaults to `development` for sandbox builds. Set it to `production` when signing for production. The simulator artifact is for UI tests.
- **Google**. Register the Android package `io.github.ramongranda.amk` in Firebase. Enable the [FCM HTTP v1 API](https://firebase.google.com/docs/cloud-messaging/send/v1-api). Set `STUDIO_FCM_CREDENTIALS` to the path of a service account JSON with permission to send messages in that project. For a private Android build, supply Gradle properties `studio.google_app_id` (mobile SDK app ID), `studio.google_api_key` (Android client API key), `studio.gcm_defaultSenderId` (project number) and `studio.project_id` (project ID). These client values are embedded in the APK. Never put the service account in the app. The public debug APK ships without project-specific Firebase settings.

### Privacy and verification

The optional `push` list in the pairing document advertises available providers. The app transmits a provider device token, priority, quiet hours and UTC offset only after opting in. The pair server accepts up to eight devices over authenticated `POST /v1/push`. A mode of zero removes the subscription. Disconnecting attempts removal. If a device is offline, loses its session or cannot confirm removal, revoke the QR session or stop the pair process to revoke all subscriptions immediately. Registrations exist in process memory until removal or expiry. Provider SDKs manage their own device identifiers. Pair only with trusted computers.

The server checks grouped task incidents, suppresses the initial snapshot and sends at most one generic message per device per poll. Quiet hours use the offset last registered by the device. Refresh the settings after a zone change. Providers receive the delivery token, application identity and timing, with no report, task labels, note content, approval subjects or pairing credentials. Delivery uses zero storage time and is best effort. A successful registration confirms acceptance by Studio only.

To test, select **Solo fallos**, set equal quiet hours, allow one polling cycle and dismiss the app. On the workstation run `amk-dashboard track local test -- false` on Linux or macOS. This creates a deliberate failure in the activity history. Expect a single alert, then verify that stopping the session prevents further alerts. Use a disposable state directory for isolated tests and set the same `STUDIO_STATE` for both commands.

## Local notifications

Open **Notificaciones** in the sections menu. Select **Solo fallos** or **Todos los avisos** to request system permission. Delivery starts disabled. Quiet hours use the device clock, default to 22:00–07:00 and can cross midnight. Equal hours disable silence. The history keeps up to 100 observed events even when banners are muted. **Borrar historial** clears the local copy. An active incident can appear again on a new connection.

While connected in the foreground, the first report establishes a baseline. Each later poll can produce one local banner for new matching events. Background delivery requires a separate choice. Importing files or opening a review session never generates alerts. Each device stores its own preferences and event codes with timestamps. The pairing credential, note text and review subjects stay out of this history.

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
