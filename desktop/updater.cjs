/**
 * In-app updates for the Windows desktop app (main process).
 *
 * Bundled by esbuild into dist-server/updater.cjs (see "build:server" in package.json), because the
 * installer ships without node_modules. electron-updater reads resources/app-update.yml, which
 * electron-builder writes from the "publish" block in electron-builder.json.
 *
 * Flow: check (startup + every 6 h, or from the menu) -> "available" -> the person presses
 * "Update now" -> download with progress -> "ready" -> "Restart & install". Nothing downloads or
 * installs without that button press.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { app, ipcMain } = require('electron');

const STATE_CHANNEL = 'ucs-update:state';
const FIRST_CHECK_MS = 8000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const PLACEHOLDER = 'YOUR-GITHUB-USERNAME';

/** idle | checking | none | available | downloading | ready | error | disabled */
let state = { status: 'idle', currentVersion: app.getVersion(), version: null, percent: 0, message: '' };
let getWindow = () => null;
/** Saves the page's last edits; false when the person wants to keep working. */
let readyToClose = async () => true;
let autoUpdater = null;
let manualCheck = false;

function publish(patch) {
  state = { ...state, ...patch };
  const win = getWindow();
  if (win && !win.isDestroyed()) win.webContents.send(STATE_CHANNEL, state);
}

/** Only the app's own page (loopback server) may drive the updater. */
function trusted(event) {
  const win = getWindow();
  const frame = event?.senderFrame;
  if (!win || win.isDestroyed() || !frame || frame !== win.webContents.mainFrame) return false;
  return /^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(frame.url);
}

function updateConfigProblem() {
  if (!app.isPackaged) return 'Updates work in the installed app only.';
  const yml = path.join(process.resourcesPath, 'app-update.yml');
  if (!fs.existsSync(yml)) return 'This build has no update source.';
  let text = '';
  try {
    text = fs.readFileSync(yml, 'utf8');
  } catch {
    return 'The update settings could not be read.';
  }
  if (text.includes(PLACEHOLDER)) return 'The update link is not set up yet.';
  return '';
}

function friendlyError(err) {
  const raw = String(err?.message || err || '');
  if (/net::|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|network/i.test(raw)) return 'Could not reach the update server. Check your internet and try again.';
  if (/404|Not Found|latest\.yml/i.test(raw)) return 'No update has been published yet.';
  if (/403|rate limit/i.test(raw)) return 'The update server is busy. Try again in a little while.';
  return 'The update could not be checked. Try again later.';
}

async function check(manual) {
  if (!autoUpdater) return state;
  if (['checking', 'downloading', 'ready'].includes(state.status)) return state;
  manualCheck = Boolean(manual);
  publish({ status: 'checking', message: '' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    console.error('[updates] check failed:', err?.message || err);
    // A silent background check never bothers the person; a button press shows the reason.
    if (manualCheck) publish({ status: 'error', message: friendlyError(err) });
    else publish({ status: 'idle', message: '' });
  }
  return state;
}

function init(windowGetter, beforeInstall) {
  getWindow = windowGetter;
  if (beforeInstall) readyToClose = beforeInstall;

  ipcMain.handle('ucs-update:get', (event) => (trusted(event) ? state : null));
  ipcMain.handle('ucs-update:check', (event) => (trusted(event) ? check(true) : null));
  ipcMain.handle('ucs-update:download', async (event) => {
    // "available", or "error" after a failed download of a version that was found (Try again)
    const canDownload = state.status === 'available' || (state.status === 'error' && state.version);
    if (!trusted(event) || !autoUpdater || !canDownload) return state;
    publish({ status: 'downloading', percent: 0, message: '' });
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      publish({ status: 'error', message: friendlyError(err) });
    }
    return state;
  });
  ipcMain.handle('ucs-update:install', async (event) => {
    if (!trusted(event) || !autoUpdater || state.status !== 'ready') return state;
    if (!(await readyToClose())) return state;
    // Silent installer, then the new version opens by itself.
    autoUpdater.quitAndInstall(true, true);
    return state;
  });

  const problem = updateConfigProblem();
  if (problem) {
    state = { ...state, status: 'disabled', message: problem };
    return;
  }

  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('update-available', (info) => {
    publish({ status: 'available', version: info?.version || null, percent: 0, message: '' });
  });
  autoUpdater.on('update-not-available', () => {
    publish({ status: manualCheck ? 'none' : 'idle', version: null, message: '' });
  });
  autoUpdater.on('download-progress', (p) => {
    publish({ status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(p?.percent || 0))) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    publish({ status: 'ready', version: info?.version || state.version, percent: 100, message: '' });
  });
  autoUpdater.on('error', (err) => {
    if (state.status === 'downloading') publish({ status: 'error', message: friendlyError(err) });
  });

  setTimeout(() => check(false), FIRST_CHECK_MS).unref?.();
  setInterval(() => check(false), CHECK_EVERY_MS).unref?.();
}

module.exports = { init };
