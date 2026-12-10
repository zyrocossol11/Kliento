# Kliento

**Kliento** is a minimalist, self-hosted bookmark index designed to run in Docker, paired with a cross-browser extension for **Chrome** and **Firefox** that sends any webpage straight to your index.

---

## Features

- **Minimalist Index UI**: Clean two-column layout with collections (`All Bookmarks`, `Pinned`, `Unread`, `Archived`), `#tag` filtering, live search (`/`), sorting, `Detailed` / `Compact` density modes, and Light / Dark theme.
- **Built-in Minimal Reader & PDF Viewer ("Read here")**: Click **Read here** on any bookmark to read inside Kliento without leaving the app:
  - **PDF documents** (`.pdf`): Built-in PDF.js page canvas renderer with page navigation, zoom, text extraction view, and download.
  - **Web articles** (HTML): Extracts clean article prose, headings, lists, blockquotes, and code blocks with reading time, serif/sans toggle, and adjustable font sizes.
  - **Other readable extensions**: Native support for Markdown (`.md`, `.markdown`), Plain Text & Logs (`.txt`, `.log`, `.rst`, `.adoc`), CSV/TSV tables (`.csv`, `.tsv`), formatted JSON (`.json`), YAML/TOML/INI, and XML / RSS / Atom feeds (`.xml`, `.rss`, `.atom`).
- **Single-Container SQLite Storage**: Uses Node 22's built-in `node:sqlite` (`WAL` mode) stored in a persistent Docker volume—no external database service required.
- **Chrome & Firefox Extensions**: Manifest V3 extension supporting instant one-click toolbar capture, right-click context menu (`Save to Kliento`), and keyboard shortcut (`Alt+Shift+B`).
- **One-Click Extension Packaging**: Download ready-to-load `.zip` bundles for Chrome and Firefox straight from the **Extension** tab inside Kliento.
- **Optional Workspace Lock & Scoped API Tokens**: Protect the web UI with a workspace password and issue revocable Bearer tokens for your browser extensions.

---

## Understanding `DATA_DIR`, `INDEX_PASSWORD`, and `EXTENSION_TOKEN`

You do **not** need external accounts or pre-existing keys—all three environment variables are optional and created/chosen by you:

| Variable | Where do you get it? | What happens if you leave it blank? |
| :--- | :--- | :--- |
| `DATA_DIR` | **Pre-set in Docker** (`/app/data`, backed by the `kliento_data` volume). For local non-Docker runs, defaults to `./data`. | Automatically uses `/app/data` (Docker) or `./data` (local) and creates `bookmarks.db` on first start. |
| `INDEX_PASSWORD` | **You choose it yourself** (any password you want to lock the web UI, e.g. in `.env`). | Kliento opens immediately without a login screen. You can also set or remove a workspace password anytime in **Settings**. |
| `EXTENSION_TOKEN` | **Recommended:** generate it with one click inside the **Extension** tab of Kliento. Or create your own random string (e.g. `openssl rand -hex 24`) in `.env`. | Dynamic tokens generated in the **Extension** tab still work and can be revoked individually at any time. |

---

## 1. Quick Start with Docker (Recommended)

### Prerequisites
- [Docker](https://docs.docker.com/get-docker/) and Docker Compose v2 (`docker compose`)

### Step-by-Step Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/zyrocossol11/Kliento.git kliento
   cd kliento
   ```

2. **(Optional) Configure `.env`**
   If you want to lock the web UI or change the host port before starting:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set any values you want:
   ```env
   PORT=3000
   INDEX_PASSWORD=your-chosen-password
   # Optional: generate a random token with `openssl rand -hex 24`
   EXTENSION_TOKEN=
   ```
   > **Tip:** Leaving `.env` uncreated or leaving `INDEX_PASSWORD` and `EXTENSION_TOKEN` empty is completely fine for quick local use—you can generate extension tokens and set a workspace password from the web UI later.

3. **Build and start Kliento**
   ```bash
   docker compose up -d --build
   ```

4. **Open Kliento**
   Visit `http://localhost:3000` (or `http://<your-server-ip>:3000`).

5. **Verify container health**
   ```bash
   docker compose ps
   curl http://localhost:3000/api/health
   ```

### Backing Up Your Bookmarks

- **From the UI**: Go to **Settings -> Export JSON** to download a portable JSON backup.
- **From Docker**: Your SQLite database lives inside the `kliento_data` volume at `/app/data/bookmarks.db`.
  ```bash
  docker compose cp kliento:/app/data/bookmarks.db ./bookmarks-backup.db
  ```

---

## 2. Installing the Browser Extension (Chrome & Firefox)

### Option A: Download directly from Kliento (Easiest)

1. Open Kliento in your browser and click **Extension** in the top bar.
2. Click **Chrome (.zip)** or **Firefox (.zip)** and extract the downloaded archive into a permanent folder on your computer.
3. *(Recommended)* Under **2. Extension API Tokens**, enter a label (e.g. `My Laptop`) and click **Generate Token**, then copy the `kl_...` token.

### Option B: Load directly from the repository

- **Chrome / Chromium / Brave / Edge**:
  1. Open `chrome://extensions`.
  2. Enable **Developer mode** (top-right toggle).
  3. If loading from the extracted `.zip`, click **Load unpacked** and select the extracted folder. *(If loading directly from the git repo without downloading the `.zip`, copy `extension/chrome/manifest.json` alongside the contents of `extension/shared/` into one folder first, or download the `.zip` from the web UI).*

- **Firefox**:
  1. Open `about:debugging#/runtime/this-firefox`.
  2. Click **Load Temporary Add-on...** and select `manifest.json` inside the extracted Firefox `.zip` folder.

### Connecting the Extension to Your Server

1. Click the **Kliento** icon in your browser toolbar.
2. Enter your **Kliento Server URL** (e.g., `http://localhost:3000` or `https://marks.yourdomain.com`).
3. Paste your **Extension API Token** (`kl_...`) if you generated one or if `INDEX_PASSWORD` / `EXTENSION_TOKEN` is enabled.
4. Click **Save Settings**.

Once configured:
- **Toolbar Click**: Automatically sends the active tab to your Kliento index (you can toggle automatic capture in extension **Settings** to edit tags/notes before saving).
- **Right-Click Context Menu**: Right-click any page or link and choose **Save to Kliento**.
- **Keyboard Shortcut**: Press `Alt+Shift+B` to save the active tab immediately.

---

## 3. Running Without Docker (Local Development)

Requires **Node.js 22+** (uses built-in `node:sqlite`).

```bash
npm install
npm run dev
```

For production builds without Docker:

```bash
npm install
npm run build
NODE_ENV=production npm start
```

Run tests and type checks:

```bash
npm test
npm run lint
```

---

## 4. API Reference

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Health check (`{ ok: true, count }`) |
| `GET /api/bookmarks` | Session (if locked) | List all bookmarks |
| `POST /api/bookmarks` | Session or `Bearer <EXTENSION_TOKEN>` | Save or update a bookmark (`{ url, title, tags, note, source }`) |
| `PATCH /api/bookmarks/:id` | Session (if locked) | Update title, URL, tags, note, pinned, unread, or archived |
| `DELETE /api/bookmarks/:id` | Session (if locked) | Delete a bookmark |
| `GET /api/extension/download?browser=chrome\|firefox` | Public | Download packaged extension `.zip` |
