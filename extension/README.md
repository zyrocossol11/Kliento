# Kliento Browser Extension (Chrome & Firefox)

This folder contains the cross-browser Manifest V3 extension that sends any active webpage directly to your self-hosted Kliento Docker server.

## Structure

- `chrome/manifest.json` — Chrome Manifest V3 (`service_worker`)
- `firefox/manifest.json` — Firefox Manifest V3 (`scripts` + `browser_specific_settings.gecko`)
- `shared/` — Shared popup UI, background script, and PNG icons

## Installing from the Kliento Web UI (Recommended)

1. Open your running Kliento web app and click **Extension**.
2. Download **Chrome (.zip)** or **Firefox (.zip)** and extract it into a folder.
3. Generate an **Extension API Token** in the same page and copy it.
4. **Chrome**: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted folder.
5. **Firefox**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `manifest.json` inside the extracted folder.
6. Click the Kliento toolbar icon to enter your Server URL (e.g. `http://localhost:3000`) and API Token. By default, clicking the icon sends the active tab directly to your index.
