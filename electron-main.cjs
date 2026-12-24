/** Husnexa Captionit (formerly Urdu Caption Studio) — desktop application main process. */

const { app, BrowserWindow, dialog, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_NAME = 'Husnexa Captionit';
// Saved clips, captions, settings and the encrypted API keys live in %APPDATA%\Husnexa Captionit.
// Kept separate from the older Urdu Caption Studio so both apps can be installed side-by-side.
app.setPath('userData', path.join(app.getPath('appData'), 'Husnexa Captionit'));
app.setName(APP_NAME);
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  let mainWindow = null;
  let backendServer = null;
  let backendModule = null;

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  async function startBackendServer() {
    const bundledServerPath = path.join(__dirname, 'dist-server', 'server.cjs');
    const distPath = path.join(__dirname, 'dist');
    if (!fs.existsSync(bundledServerPath) || !fs.existsSync(path.join(distPath, 'index.html'))) {
      throw new Error('The desktop app files are incomplete. Rebuild the app with npm run desktop:exe.');
    }

    process.env.NODE_ENV = 'production';
    // Separate default port from the older Urdu Caption Studio (47321) so both apps can run side-by-side
    // without sharing browser origin preferences; falls back to any free port if busy
    process.env.PORT = '47322';
    process.env.UCS_PORT_FALLBACK = '1';
    process.env.UCS_DESKTOP = '1';
    process.env.HOST = '127.0.0.1';
    process.env.UCS_USER_DATA_DIR = app.getPath('userData');
    process.env.UCS_ENV_PATH = path.join(app.getPath('userData'), '.env');
    process.env.UCS_APP_ROOT = __dirname;
    process.env.UCS_SESSION_ONLY = '1';
    const existingJobsDir = path.join(app.getPath('userData'), 'data', 'jobs');
    const hasPriorDesktopData =
      fs.existsSync(existingJobsDir) && fs.readdirSync(existingJobsDir).length > 0;
    process.env.UCS_TOUR_DEFAULT_SEEN = hasPriorDesktopData ? '1' : '0';
    process.env.UCS_DIST_DIR = distPath;
    globalThis.ucsSafeStorage = safeStorage;

    backendModule = require(bundledServerPath);
    if (!backendModule.serverReady) {
      throw new Error('The bundled server did not expose its startup status. Rebuild the desktop app.');
    }
    backendServer = await backendModule.serverReady;
    const address = backendServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('The local server did not provide a usable address.');
    }
    return `http://127.0.0.1:${address.port}`;
  }

  /** True once the page has saved everything (or the person chose to close anyway). */
  let closeApproved = false;
  let askingToClose = false;

  /** Lets the page save its last edits, and asks first when a job is still running. False = stay open. */
  async function readyToClose() {
    const win = mainWindow;
    if (closeApproved || !win || win.isDestroyed() || win.webContents.isCrashed()) return true;
    const answer = await Promise.race([
      win.webContents.executeJavaScript('window.ucsBeforeClose ? window.ucsBeforeClose() : null').catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve({ saved: false, busy: '' }), 5000)),
    ]);
    const problem = answer?.busy || (answer && !answer.saved ? 'Your last changes could not be saved.' : '');
    if (problem && !win.isDestroyed()) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Keep the app open', 'Close anyway'],
        defaultId: 0,
        cancelId: 0,
        title: APP_NAME,
        message: problem,
        detail: 'If you close the app now, this work is lost.',
      });
      if (response === 0) return false;
    }
    closeApproved = true;
    return true;
  }

  let updaterStarted = false;
  /** In-app updates (dist-server/updater.cjs, bundled from desktop/updater.cjs). A failure here never stops the app. */
  function startUpdater() {
    if (updaterStarted) return;
    updaterStarted = true;
    try {
      require(path.join(__dirname, 'dist-server', 'updater.cjs')).init(() => mainWindow, readyToClose);
    } catch (err) {
      console.error('Updates are unavailable:', err);
    }
  }

  async function createWindow() {
    const appUrl = await startBackendServer();
    mainWindow = new BrowserWindow({
      width: 1480,
      height: 920,
      minWidth: 1024,
      minHeight: 680,
      title: APP_NAME,
      backgroundColor: '#F4F5FB',
      autoHideMenuBar: true,
      icon: path.join(__dirname, 'public', 'pwa-512x512.png'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        preload: path.join(__dirname, 'electron-preload.cjs'),
      },
    });
    startUpdater();

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
      return { action: 'deny' };
    });
    // Only the app's own page may ever fill this window (e.g. not a file dropped on it)
    const appOrigin = new URL(appUrl).origin;
    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (!URL.canParse(url) || new URL(url).origin !== appOrigin) event.preventDefault();
    });
    closeApproved = false;
    mainWindow.on('close', (event) => {
      if (closeApproved) return;
      event.preventDefault();
      if (askingToClose) return;
      askingToClose = true;
      readyToClose()
        .then((ok) => {
          if (ok) mainWindow?.close();
        })
        .finally(() => {
          askingToClose = false;
        });
    });
    // Windows is shutting down: never hold it up
    mainWindow.on('session-end', () => {
      closeApproved = true;
    });
    mainWindow.on('closed', () => {
      mainWindow = null;
    });
    await mainWindow.loadURL(appUrl);
  }

  app.whenReady().then(() => createWindow()).catch(async (err) => {
    console.error(`${APP_NAME} failed to start:`, err);
    await dialog.showMessageBox({
      type: 'error',
      title: `${APP_NAME} could not start`,
      message: 'The desktop app could not start its local service.',
      detail: err?.message || String(err),
    });
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow().catch(console.error);
  });

  // Not before-quit: that fires while the page may still be saving its last edits
  app.on('will-quit', () => {
    backendModule?.stopChildProcesses?.();
    backendModule?.clearDesktopSessionData?.();
    if (backendServer?.listening) backendServer.close();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
