# 🐱 KittyPlanner

> Your calm, beautiful daily companion — built with pure HTML, CSS & vanilla JS.

---

## 📁 Project Structure

```
KittyPlanner/
├── index.html       — App shell, all markup
├── styles.css       — Complete theming system (8 themes, dark mode)
├── script.js        — All logic (7 clean modules)
└── README.md        — This file
```

---

## 🚀 Quick Start

Just open `index.html` in any modern browser. No build step, no dependencies, fully offline.

---

## 📱 Convert to Android APK (Capacitor)

### Prerequisites
```bash
npm install -g @ionic/cli
npm install @capacitor/core @capacitor/cli @capacitor/android
```

### Steps
```bash
# 1. Init Capacitor
npx cap init KittyPlanner com.yourname.kittyplanner --web-dir .

# 2. Add Android
npx cap add android

# 3. Copy web assets
npx cap copy android

# 4. Open in Android Studio
npx cap open android

# 5. Build APK in Android Studio:
#    Build > Generate Signed Bundle/APK > APK
```

### 🔔 Plug in Native Notifications (Capacitor)
In `script.js`, find `NotificationManager`. The `platform === 'capacitor'` branches are ready.
Uncomment and adapt:
```javascript
// In NotificationManager.schedule():
const { LocalNotifications } = Capacitor.Plugins;
await LocalNotifications.requestPermissions();
await LocalNotifications.schedule({
  notifications: [{
    id: id,
    title: title,
    body: body,
    schedule: { at: new Date(at) },
    sound: 'default',
    actionTypeId: '',
    extra: null
  }]
});
```
Install the plugin:
```bash
npm install @capacitor/local-notifications
npx cap sync
```

---

## 🖥️ Convert to Windows/macOS/Linux Desktop (Electron)

### Prerequisites
```bash
npm init -y
npm install --save-dev electron electron-builder
```

### main.js (create in project root)
```javascript
const { app, BrowserWindow, Notification } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 420, height: 860,
    minWidth: 380, minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
    },
    titleBarStyle: 'hiddenInset',
    icon: path.join(__dirname, 'icon.png'),
  });
  win.loadFile('index.html');
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
```

### preload.js (expose notification API to renderer)
```javascript
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electron', {
  notifications: {
    schedule: (opts) => ipcRenderer.invoke('schedule-notification', opts),
    requestPermission: () => ipcRenderer.invoke('notification-permission'),
  }
});
```

### package.json scripts
```json
{
  "main": "main.js",
  "scripts": {
    "start": "electron .",
    "build:win":   "electron-builder --win",
    "build:mac":   "electron-builder --mac",
    "build:linux": "electron-builder --linux"
  },
  "build": {
    "appId": "com.yourname.kittyplanner",
    "productName": "KittyPlanner",
    "directories": { "output": "dist" },
    "files": ["**/*"],
    "win":   { "target": "nsis" },
    "mac":   { "target": "dmg" },
    "linux": { "target": "AppImage" }
  }
}
```

### 🔔 Plug in Native Notifications (Electron)
In `script.js`, the `platform === 'electron'` branch is ready. Connect via IPC:
```javascript
// In renderer (script.js NotificationManager.schedule):
window.electron.notifications.schedule({ id, title, body, at });

// In main.js:
const { ipcMain, Notification } = require('electron');
ipcMain.handle('schedule-notification', (event, { title, body, at }) => {
  const delay = new Date(at) - Date.now();
  if (delay > 0) {
    setTimeout(() => {
      new Notification({ title, body }).show();
    }, delay);
  }
});
```

---

## 🎨 Themes Available

| Theme     | Feel              |
|-----------|-------------------|
| 🍎 Apple  | Clean glass, pink |
| ⚫ OLED   | Pure black luxury |
| 📄 Paper  | Warm beige journal|
| 🌙 Midnight| Deep professional|
| 🌿 Forest | Natural greens    |
| ⚡ Cyber  | Neon purple       |
| 🕷️ Spider | Red & black       |
| 📺 Retro  | Warm amber glow   |

---

## ⌨️ Keyboard Shortcuts

| Shortcut         | Action          |
|------------------|-----------------|
| `Ctrl/Cmd + K`   | Open search     |
| `Ctrl/Cmd + N`   | New task        |
| `Escape`         | Close modals    |

---

## 🏗️ Architecture Modules

| Module               | Responsibility                          |
|----------------------|-----------------------------------------|
| `StorageManager`     | Versioned localStorage, migration, backup|
| `StateManager`       | Reactive state, auto-save               |
| `ThemeManager`       | 8 themes, smooth transitions            |
| `NotificationManager`| Platform abstraction (Web/Capacitor/Electron)|
| `AnimationManager`   | Confetti, micro-interactions            |
| `UIManager`          | DOM rendering, modals                   |
| `DragManager`        | Drag-and-drop reorder                   |
| `SearchManager`      | Instant search with filter              |
| `ImportExportManager`| JSON backup/restore                     |
| `SchedulerManager`   | Daily reset, reminder scheduling        |

---

## 💾 Data Schema (v3)

All data stored in `localStorage` key `kittyplanner_v3`. Exported JSON includes:
- `settings` — theme, clock format, animation, notification prefs
- `namaz` — prayers, icons, daily completion map
- `tilawat` — daily done map, streak counter
- `tasks` — array of task objects with reminder times
- `habits` — array of habit objects with daily done map
- `categories` — custom categories with colors
- `history` — past day snapshots
- `cardOrder` — home card drag order

---

## 📜 License

MIT — build anything you want with it.
