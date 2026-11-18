/** Captionit (formerly Urdu Caption Studio) — desktop application main process. */

const { app, BrowserWindow, dialog, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_NAME = 'Captionit';
// Saved clips, captions, settings and the encrypted API keys live in %APPDATA%\Urdu Caption Studio.
// The app was renamed, but it keeps using that folder so nothing is lost; set before anything reads it.
app.setPath('userData', path.join(app.getPath('appData'), 'Urdu Caption Studio'));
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
    // The same address every time, so the app's saved preferences (timeline layout, etc.) are kept;
    // the server falls back to any free port if this one is busy
    process.env.PORT = '47321';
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

  async function createWindow() {
    const appUrl = await startBackendServer();
    mainWindow = new BrowserWindow({
      width: 1480,
      height: 920,
      minWidth: 1024,
      minHeight: 680,
      title: APP_NAME,
      backgroundColor: '#F3F5F9',
      autoHideMenuBar: true,
      icon: path.join(__dirname, 'public', 'pwa-512x512.png'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
      return { action: 'deny' };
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

  app.on('before-quit', () => {
    backendModule?.clearDesktopSessionData?.();
    if (backendServer?.listening) backendServer.close();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
