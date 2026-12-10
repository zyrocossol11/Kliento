# Kliento Browser Extension (Chrome & Firefox)

This folder contains the cross-browser Manifest V3 extension that sends any active webpage directly to your self-hosted Kliento Docker server.

## Structure

- `chrome/manifest.json` — Chrome Manifest V3 (`service_worker`)
- `firefox/manifest.json` — Firefox Manifest V3 (`scripts` + `browser_specific_settings.gecko`)
- `shared/` — Shared popup UI, background script, and PNG icons

## Installing from the Kliento Web UI (Recommended)

1. Open your running Kliento web app and click **Extension**.
2. Download **Chrome (.zip)** or **Firefox (.zip)** and **extract (unzip)** it into a folder.
3. Generate an **Extension API Token** in the same page and copy it.
4. **Chrome**: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted folder.
5. **Firefox**:
   - Do **not** install the unsigned `.zip` via `about:addons` on standard Firefox Release (Firefox blocks unsigned archives with `"This add-on could not be installed because it has not been verified"`).
   - **Temporary (All Firefox editions)**: extract the `.zip`, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select **`manifest.json`** inside the extracted folder.
   - **Permanent unsigned (Developer Edition / Nightly / ESR)**: set `xpinstall.signatures.required` to `false` in `about:config`, then install the `.zip` in `about:addons`.
   - **Permanent Bookmarklet (Standard Firefox Release)**: copy the Bookmarklet code from the **Extension** page in Kliento and save it on your Bookmarks Toolbar.
   - **Self-signed `.xpi` (Standard Firefox Release)**: Use the **Official Mozilla Signing** form on the **Extension** page in Kliento with free AMO API keys from `addons.mozilla.org/developers/addon/api/key/` (or run `npm run sign:firefox`), or download **AMO-Ready (.zip)** from `/api/extension/download?browser=firefox-amo` to upload manually at Mozilla Developer Hub (*On your own*).
6. Click the Kliento toolbar icon to enter your Server URL (e.g. `http://localhost:3000`) and API Token. By default, clicking the icon sends the active tab directly to your index.


