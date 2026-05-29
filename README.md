<p align="center">
  <img src="icons/icon128.png" alt="WairPlay Logo" width="100" />
</p>

<h1 align="center">WairPlay — Browser Extension</h1>

<p align="center">
  <strong>AirDrop for Windows</strong> — Peer-to-peer file transfers between devices, right from your browser toolbar.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Manifest-V3-blue?style=flat-square" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/WebRTC-P2P-00d4ff?style=flat-square" alt="WebRTC" />
  <img src="https://img.shields.io/badge/Socket.IO-Signaling-a855f7?style=flat-square" alt="Socket.IO" />
  <img src="https://img.shields.io/badge/Version-1.1.0-34d399?style=flat-square" alt="Version 1.1.0" />
</p>

---

## ✨ Features

- **P2P File Transfers** — Files travel directly between devices via WebRTC DataChannels. No cloud intermediary, no file size limits imposed by a server.
- **Device Discovery** — Automatically discovers other WairPlay peers connected to the same signaling server.
- **Multi-File Support** — Select and send multiple files in a single transfer session.
- **System Notifications** — Incoming transfer requests appear as native OS notifications with Accept / Decline buttons.
- **Silent Downloads** — Received files are saved directly to the browser's default download folder.
- **Transfer History** — Keeps a log of the last 10 sent/received files.
- **Custom Device Name** — Rename your device so other peers can easily identify you.
- **Configurable Server** — Point the extension at your own self-hosted WairPlay signaling server.
- **Debug Logging** — Built-in debug console accessible by double-clicking the footer.

---

## 🏗️ Architecture

WairPlay uses a **three-layer Manifest V3 architecture**:

```
┌──────────────────────────────────────────────────────┐
│  Popup  (popup.html / popup.js)                      │
│  • UI rendering, device list, transfer progress      │
│  • File picker (sends Blob URLs to offscreen)        │
│  • Inline device renaming & settings panel           │
├──────────────────────────────────────────────────────┤
│  Background Service Worker  (background.js)          │
│  • Manages offscreen document lifecycle              │
│  • Proxies chrome.storage for offscreen context      │
│  • Shows system notifications for incoming requests  │
│  • Routes Accept / Decline responses                 │
├──────────────────────────────────────────────────────┤
│  Offscreen Document  (offscreen.html / offscreen.js) │
│  • Persistent Socket.IO connection to server         │
│  • WebRTC peer connection & data channel management  │
│  • Chunked file transfer engine (64 KB chunks)       │
│  • Triggers chrome.downloads for received files      │
└──────────────────────────────────────────────────────┘
```

### Why an Offscreen Document?

Manifest V3 service workers cannot use WebRTC or maintain persistent WebSocket connections. The offscreen document runs in a DOM context (with `WEB_RTC` and `BLOBS` reasons), enabling long-lived Socket.IO and `RTCPeerConnection` instances.

---

## 📦 Project Structure

```
wairplay-extension/
├── manifest.json          # Chrome extension manifest (MV3)
├── background.js          # Service worker — lifecycle & notifications
├── popup.html             # Extension popup UI (glassmorphism design)
├── popup.js               # Popup controller & message passing
├── offscreen.html         # Offscreen document shell
├── offscreen.js           # Socket.IO + WebRTC + transfer orchestrator
├── icons/
│   ├── icon16.png         # Toolbar icon (16×16)
│   ├── icon48.png         # Extension page icon (48×48)
│   └── icon128.png        # Store / install icon (128×128)
└── js/
    ├── socket.io.js       # Socket.IO client library (bundled)
    ├── webrtc.js          # WairPlayPeer — RTCPeerConnection wrapper
    ├── transfer.js        # WairPlayTransfer — chunked send/receive engine
    └── onerror.js         # Global error interceptor for offscreen context
```

---

## 🚀 Installation

### From Source (Developer Mode)

1. **Clone or download** this repository:
   ```bash
   git clone https://github.com/YOUR_USERNAME/wairplay-extension.git
   ```

2. Open **Chrome** and navigate to:
   ```
   chrome://extensions
   ```

3. Enable **Developer mode** (toggle in the top-right corner).

4. Click **"Load unpacked"** and select the `wairplay-extension/` folder.

5. The WairPlay icon (✈️) will appear in your browser toolbar.

---

## 📖 Usage

### Sending Files

1. Click the **WairPlay icon** in your toolbar to open the popup.
2. Wait for nearby devices to appear under **"Nearby Devices"**.
3. Click on the target device → a file picker will open.
4. Select one or more files → the transfer request is sent to the receiver.
5. Once the receiver accepts, the P2P connection is established and files are transferred directly.

### Receiving Files

1. Keep the extension installed — it runs in the background automatically.
2. When another device sends you files, a **system notification** will appear.
3. Click **Accept** to begin receiving, or **Decline** to reject.
4. Files are saved to your browser's default **Downloads** folder.

### Renaming Your Device

- **Quick rename:** Click the green device badge in the header → type a new name → press Enter.
- **Settings panel:** Click the ⚙️ gear icon → update the "Device Name" field → click Save.

### Changing the Server URL

1. Click the ⚙️ gear icon in the popup header.
2. Enter your custom WairPlay signaling server URL.
3. Click **Save** — the extension will reconnect automatically.

---

## ⚙️ Configuration

| Setting | Default | Storage Key | Description |
|---|---|---|---|
| Server URL | `https://wairplay.onrender.com` | `serverUrl` | Signaling server endpoint |
| Device Name | `Chrome Extension` | `deviceName` | Display name visible to other peers |
| Device ID | Auto-generated UUID | `deviceId` | Persistent unique identifier |

All settings are persisted in `chrome.storage.local`.

---

## 🔧 Technical Details

### Signaling Flow

```
Sender                    Server                    Receiver
  │                         │                          │
  ├── send-file-request ──→ │ ── file-request ───────→ │
  │                         │                          │
  │                         │ ←── accept-file ──────── │
  │ ←── file-accepted ──── │                          │
  │                         │                          │
  ├── signal (offer) ─────→ │ ── signal (offer) ─────→ │
  │                         │ ←── signal (answer) ──── │
  │ ←── signal (answer) ── │                          │
  │                         │                          │
  │ ←─────────── ICE candidates exchange ───────────→ │
  │                         │                          │
  │ ◄═══════════ WebRTC DataChannel (P2P) ══════════► │
  │         64KB chunks, backpressure-aware            │
```

### Transfer Protocol

- Files are sent as **64 KB chunks** over an ordered WebRTC DataChannel.
- **Backpressure handling**: If the DataChannel buffer exceeds 1 MB, sending pauses until `bufferedamountlow` fires.
- **Control messages** (JSON): `file-meta`, `file-end`, `all-done` delimit individual files and the overall transfer.

### Permissions

| Permission | Reason |
|---|---|
| `offscreen` | Create offscreen document for WebRTC/Socket.IO |
| `downloads` | Save received files to the user's download folder |
| `notifications` | Show Accept/Decline prompts for incoming transfers |
| `storage` | Persist device name, server URL, transfer history |
| `tabs` | Detect if WairPlay web client tab is already open |

---

## 🛠️ Development

### Prerequisites

- **Google Chrome** (or any Chromium-based browser) v116+
- A running WairPlay signaling server (default: `https://wairplay.onrender.com`)

### Debug Logs

The extension writes structured logs to `chrome.storage.local` under the `debug_logs` key. To view them:

1. Open the popup.
2. **Double-click** the footer text ("WairPlay is scanning devices on the same network").
3. A scrollable debug console will appear at the bottom of the popup.

Logs are prefixed by context: `BgLog` (background), `PopLog` (popup), `OffLog` (offscreen).

### Inspecting the Offscreen Document

1. Navigate to `chrome://extensions`.
2. Find WairPlay → click **"service worker"** to open DevTools for the background script.
3. In the console, the offscreen document's logs are also relayed via `chrome.storage`.

---

## 🤝 Related Projects

- **[WairPlay Web Client](https://wairplay.onrender.com)** — The companion web app that runs in the browser. Devices running the web client and this extension can discover and transfer files to each other seamlessly.

---

## 📄 License

This project is open source. See the [LICENSE](LICENSE) file for details.
