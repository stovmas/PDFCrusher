/**
 * PDFCrusher – Electron main process.
 *
 * 1. Shows a sleek splash screen on launch
 * 2. Checks for Python & Java, guides user if missing
 * 3. Auto-creates a venv and installs deps on first run
 * 4. Spawns the FastAPI backend as a child process
 * 5. Opens the main window once the server is live
 */

const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const net = require('net');

// Handle Squirrel events for Windows installer
if (require('electron-squirrel-startup')) app.quit();

/* ─── Paths ─────────────────────────────────────────────────── */
const IS_PACKAGED = app.isPackaged;
const ROOT = IS_PACKAGED
  ? path.join(process.resourcesPath)
  : path.join(__dirname, '..');
const APP_DIR = IS_PACKAGED
  ? path.join(ROOT, 'app')
  : path.join(ROOT, 'app');
const VENV_DIR = path.join(app.getPath('userData'), 'venv');
const PORT = 18765;

let mainWindow = null;
let splashWindow = null;
let backendProcess = null;

/* ─── Splash Screen ─────────────────────────────────────────── */
function createSplash() {
  splashWindow = new BrowserWindow({
    width: 480,
    height: 380,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
  splashWindow.center();
}

/* ─── Main Window ───────────────────────────────────────────── */
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 780,
    minWidth: 800,
    minHeight: 600,
    show: false,
    backgroundColor: '#f8f7fc',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  mainWindow.loadURL(`http://127.0.0.1:${PORT}`);

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.destroy();
    mainWindow.show();
  });

  mainWindow.on('closed', () => { mainWindow = null; });

  // Open external links in system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

/* ─── Dependency Checks ─────────────────────────────────────── */
function which(cmd) {
  try {
    const result = execSync(
      process.platform === 'win32' ? `where ${cmd}` : `which ${cmd}`,
      { stdio: 'pipe', timeout: 5000 }
    );
    return result.toString().trim().split('\n')[0].trim();
  } catch {
    return null;
  }
}

function findPython() {
  // Try common names
  for (const name of ['python3', 'python']) {
    const p = which(name);
    if (p) {
      try {
        const ver = execSync(`"${p}" --version`, { stdio: 'pipe', timeout: 5000 }).toString();
        const match = ver.match(/(\d+)\.(\d+)/);
        if (match && (parseInt(match[1]) > 3 || (parseInt(match[1]) === 3 && parseInt(match[2]) >= 10))) {
          return p;
        }
      } catch { /* skip */ }
    }
  }
  return null;
}

function findJava() {
  const j = which('java');
  if (!j) return null;
  try {
    const ver = execSync('"java" -version', { stdio: 'pipe', timeout: 5000 }).toString()
      + execSync('"java" -version 2>&1', { stdio: 'pipe', timeout: 5000 }).toString();
    return j;
  } catch {
    return null;
  }
}

/* ─── Virtual Environment & Deps ────────────────────────────── */
function venvPython() {
  return process.platform === 'win32'
    ? path.join(VENV_DIR, 'Scripts', 'python.exe')
    : path.join(VENV_DIR, 'bin', 'python');
}

function setupVenv(pythonPath) {
  return new Promise((resolve, reject) => {
    if (fs.existsSync(venvPython())) return resolve();

    const proc = spawn(pythonPath, ['-m', 'venv', VENV_DIR], { stdio: 'pipe' });
    proc.on('close', code => {
      if (code !== 0) return reject(new Error(`venv creation failed (code ${code})`));

      const reqFile = IS_PACKAGED
        ? path.join(ROOT, 'requirements.txt')
        : path.join(ROOT, 'requirements.txt');

      const pip = spawn(venvPython(), ['-m', 'pip', 'install', '-r', reqFile], {
        stdio: 'pipe',
        env: { ...process.env, VIRTUAL_ENV: VENV_DIR }
      });

      pip.on('close', pipCode => {
        if (pipCode !== 0) return reject(new Error(`pip install failed (code ${pipCode})`));
        resolve();
      });
    });
  });
}

/* ─── Start Backend ─────────────────────────────────────────── */
function startBackend() {
  return new Promise((resolve, reject) => {
    const py = venvPython();
    backendProcess = spawn(py, [
      '-m', 'uvicorn',
      'app.main:app',
      '--host', '127.0.0.1',
      '--port', String(PORT)
    ], {
      cwd: IS_PACKAGED ? ROOT : path.join(__dirname, '..'),
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, VIRTUAL_ENV: VENV_DIR }
    });

    backendProcess.on('error', err => reject(err));

    // Wait for the port to become reachable
    const poll = setInterval(() => {
      const sock = new net.Socket();
      sock.setTimeout(300);
      sock.once('connect', () => {
        sock.destroy();
        clearInterval(poll);
        resolve();
      });
      sock.once('error', () => sock.destroy());
      sock.once('timeout', () => sock.destroy());
      sock.connect(PORT, '127.0.0.1');
    }, 400);

    // Safety timeout
    setTimeout(() => {
      clearInterval(poll);
      reject(new Error('Backend did not start within 30 seconds'));
    }, 30000);
  });
}

/* ─── App Lifecycle ─────────────────────────────────────────── */
app.whenReady().then(async () => {
  createSplash();

  // 1. Check deps
  const pythonPath = findPython();
  const javaPath = findJava();
  const missing = [];
  if (!pythonPath) missing.push('Python 3.10+  →  https://www.python.org/downloads/');
  if (!javaPath) missing.push('Java 11+  →  https://adoptium.net');

  if (missing.length) {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.destroy();
    dialog.showErrorBox(
      'PDFCrusher — Missing Dependencies',
      'Please install the following, then relaunch PDFCrusher:\n\n' + missing.join('\n')
    );
    app.quit();
    return;
  }

  try {
    // 2. Setup venv (skips if already exists)
    await setupVenv(pythonPath);

    // 3. Launch backend
    await startBackend();

    // 4. Open UI
    createMainWindow();
  } catch (err) {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.destroy();
    dialog.showErrorBox('PDFCrusher — Startup Error', err.message);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (backendProcess) backendProcess.kill();
  app.quit();
});

app.on('before-quit', () => {
  if (backendProcess) backendProcess.kill();
});
