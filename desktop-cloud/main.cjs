'use strict';

const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { exec } = require('node:child_process');

const DEFAULT_CLOUD_URL = 'https://opengravity-web-kohl.vercel.app';
const CLOUD_URL = (process.env.OPENGRAVITY_CLOUD_URL || DEFAULT_CLOUD_URL).replace(/\/+$/, '');
const ALLOWED_ORIGINS = new Set([CLOUD_URL, DEFAULT_CLOUD_URL]);

const MAX_LIST_ENTRIES = 100;
const MAX_READ_BYTES = 256 * 1024;
const CMD_TIMEOUT_MS = 60_000;
const CMD_MAX_BUFFER = 1024 * 1024;

let mainWindow = null;
let tray = null;
let isQuitting = false;

function getOriginFromUrl(urlStr) {
  try {
    return new URL(urlStr).origin;
  } catch {
    return '';
  }
}

function isAllowedUrl(urlStr) {
  const origin = getOriginFromUrl(urlStr);
  if (!origin) return false;
  return ALLOWED_ORIGINS.has(origin);
}

function assertCloudOrigin(event) {
  const frameUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
  if (!isAllowedUrl(frameUrl)) {
    throw new Error(`Acceso IPC denegado desde origen no autorizado: ${frameUrl || 'desconocido'}`);
  }
}

function isBlockedSystemPath(targetPath) {
  const resolved = path.resolve(String(targetPath || ''));
  const normalized = resolved.replace(/\\/g, '/').toLowerCase();

  const blockedWin = ['c:/windows', 'c:/program files', 'c:/program files (x86)'];
  for (const prefix of blockedWin) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) return true;
  }

  const blockedUnix = ['/etc', '/usr', '/bin', '/sbin', '/boot', '/sys', '/proc'];
  for (const prefix of blockedUnix) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) return true;
  }

  return false;
}

function isInsideHomeDir(targetPath) {
  const home = path.resolve(os.homedir());
  const resolved = path.resolve(targetPath);
  const rel = path.relative(home, resolved);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isDestructiveCommand(cmd) {
  const lower = String(cmd || '').toLowerCase();
  const patterns = [
    /\brm\s+(-[a-z]*r[a-z]*f|--recursive\s+--force|-[a-z]*f[a-z]*r)\b/,
    /\bformat(\.com|\.exe)?\s+[a-z]:/,
    /\bdel\s+.*\/s.*\/q\b/,
    /\bdel\s+.*\/q.*\/s\b/,
    /\brd\s+.*\/s.*\/q\b/,
    /\brd\s+.*\/q.*\/s\b/,
    /\brmdir\s+.*\/s.*\/q\b/,
    /\bshutdown\b/,
    /\breboot\b/,
    /\breg\s+delete\b/,
    /\bdiskpart\b/,
    /\bcipher\s+\/w\b/,
  ];
  return patterns.some((re) => re.test(lower));
}

function resolveUserPath(inputPath, fallback) {
  const raw = String(inputPath || '').trim();
  if (!raw) return fallback;
  if (raw === '~') return os.homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return path.join(os.homedir(), raw.slice(2));
  }
  return path.resolve(raw);
}

function registerIpcHandlers() {
  ipcMain.handle('og-pc:info', (event) => {
    assertCloudOrigin(event);
    return {
      ok: true,
      hostname: os.hostname(),
      platform: process.platform,
      release: os.release(),
      homedir: os.homedir(),
      desktopDir: path.join(os.homedir(), 'Desktop'),
      arch: process.arch,
      appVersion: app.getVersion(),
      cloudUrl: CLOUD_URL,
    };
  });

  ipcMain.handle('og-pc:list-dir', async (event, targetPath) => {
    assertCloudOrigin(event);
    try {
      const resolved = resolveUserPath(targetPath, os.homedir());
      const dirents = await fs.promises.readdir(resolved, { withFileTypes: true });
      const entries = dirents.slice(0, MAX_LIST_ENTRIES).map((d) => ({
        name: d.name,
        type: d.isDirectory() ? 'dir' : d.isFile() ? 'file' : 'other',
        path: path.join(resolved, d.name),
      }));
      return {
        ok: true,
        path: resolved,
        entries,
        truncated: dirents.length > MAX_LIST_ENTRIES,
        totalCount: dirents.length,
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al listar carpeta' };
    }
  });

  ipcMain.handle('og-pc:read-file', async (event, filePath) => {
    assertCloudOrigin(event);
    try {
      if (!filePath || !String(filePath).trim()) {
        return { ok: false, error: 'Ruta de archivo vacía.' };
      }
      const resolved = resolveUserPath(filePath, '');
      const stat = await fs.promises.stat(resolved);
      if (!stat.isFile()) {
        return { ok: false, error: 'La ruta no corresponde a un archivo.' };
      }
      if (stat.size > MAX_READ_BYTES) {
        const fd = await fs.promises.open(resolved, 'r');
        try {
          const buf = Buffer.alloc(MAX_READ_BYTES);
          const { bytesRead } = await fd.read(buf, 0, MAX_READ_BYTES, 0);
          return {
            ok: true,
            path: resolved,
            size: stat.size,
            truncated: true,
            content: buf.subarray(0, bytesRead).toString('utf8'),
          };
        } finally {
          await fd.close();
        }
      }
      const content = await fs.promises.readFile(resolved, 'utf8');
      return {
        ok: true,
        path: resolved,
        size: stat.size,
        truncated: false,
        content,
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al leer archivo' };
    }
  });

  ipcMain.handle('og-pc:write-file', async (event, filePath, content) => {
    assertCloudOrigin(event);
    try {
      if (!filePath || !String(filePath).trim()) {
        return { ok: false, error: 'Ruta de archivo vacía.' };
      }
      const resolved = resolveUserPath(filePath, '');
      if (isBlockedSystemPath(resolved)) {
        return { ok: false, error: `Escritura bloqueada en ruta de sistema: ${resolved}` };
      }

      const exists = fs.existsSync(resolved);
      const outsideHome = !isInsideHomeDir(resolved);
      if (exists || outsideHome) {
        const reason = outsideHome
          ? 'La ruta está fuera de tu carpeta personal.'
          : 'El archivo ya existe y será sobrescrito.';
        const choice = await dialog.showMessageBox(mainWindow, {
          type: 'warning',
          buttons: ['Permitir', 'Cancelar'],
          defaultId: 1,
          cancelId: 1,
          title: 'OpenGravity Cloud — Confirmar escritura',
          message: '¿Permitir escribir este archivo en tu PC?',
          detail: `${reason}\n\nArchivo:\n${resolved}`,
        });
        if (choice.response !== 0) {
          return { ok: false, error: 'Escritura cancelada por el usuario.' };
        }
      }

      await fs.promises.mkdir(path.dirname(resolved), { recursive: true });
      const data = typeof content === 'string' ? content : String(content ?? '');
      await fs.promises.writeFile(resolved, data, 'utf8');
      return { ok: true, path: resolved, bytes: Buffer.byteLength(data, 'utf8') };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al escribir archivo' };
    }
  });

  ipcMain.handle('og-pc:open-path', async (event, targetPath) => {
    assertCloudOrigin(event);
    try {
      if (!targetPath || !String(targetPath).trim()) {
        return { ok: false, error: 'Ruta vacía.' };
      }
      const resolved = resolveUserPath(targetPath, '');
      const errMsg = await shell.openPath(resolved);
      if (errMsg) return { ok: false, error: errMsg };
      return { ok: true, path: resolved };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al abrir ruta' };
    }
  });

  ipcMain.handle('og-pc:run-command', async (event, command, cwd) => {
    assertCloudOrigin(event);
    const cmd = String(command || '').trim();
    if (!cmd) {
      return { ok: false, error: 'Comando vacío.' };
    }
    if (isDestructiveCommand(cmd)) {
      return {
        ok: false,
        error: `Comando destructivo bloqueado por seguridad: ${cmd}`,
      };
    }

    const workDir = resolveUserPath(cwd, os.homedir());
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Ejecutar en mi PC', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      title: 'OpenGravity Cloud — Confirmar comando local',
      message: 'La nube solicita ejecutar un comando en tu computadora:',
      detail: `Comando:\n${cmd}\n\nCarpeta:\n${workDir}`,
    });

    if (choice.response !== 0) {
      return { ok: false, error: 'Ejecución cancelada por el usuario.' };
    }

    return new Promise((resolve) => {
      exec(
        cmd,
        {
          cwd: workDir,
          timeout: CMD_TIMEOUT_MS,
          maxBuffer: CMD_MAX_BUFFER,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          const exitCode =
            error && typeof error.code === 'number' ? error.code : error ? 1 : 0;
          resolve({
            ok: !error,
            stdout: String(stdout || ''),
            stderr: String(stderr || (error?.message || '')),
            exitCode,
          });
        }
      );
    });
  });
}

function getIconPath() {
  const icoPath = path.join(__dirname, 'icon.ico');
  const pngPath = path.join(__dirname, 'icon.png');
  if (process.platform === 'win32' && fs.existsSync(icoPath)) return icoPath;
  return pngPath;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#0b0d14',
    title: 'OpenGravity Cloud',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: 'persist:opengravity-cloud',
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedUrl(url)) {
      return { action: 'allow' };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedUrl(targetUrl)) {
      event.preventDefault();
      if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.loadURL(CLOUD_URL);
}

function createTray() {
  const iconPath = getIconPath();
  const img = nativeImage.createFromPath(iconPath);
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
  tray.setToolTip('OpenGravity Cloud');

  const buildMenu = () => {
    let openAtLogin = false;
    try {
      openAtLogin = Boolean(app.getLoginItemSettings().openAtLogin);
    } catch {
      openAtLogin = false;
    }

    return Menu.buildFromTemplate([
      {
        label: 'Abrir OpenGravity Cloud',
        click: () => {
          if (!mainWindow) createWindow();
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        },
      },
      {
        label: 'Recargar Nube',
        click: () => {
          if (mainWindow) mainWindow.loadURL(CLOUD_URL);
        },
      },
      {
        type: 'separator',
      },
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: openAtLogin,
        click: (menuItem) => {
          try {
            app.setLoginItemSettings({ openAtLogin: menuItem.checked });
          } catch (err) {
            console.error('[og-cloud] setLoginItemSettings error:', err);
          }
          tray.setContextMenu(buildMenu());
        },
      },
      {
        type: 'separator',
      },
      {
        label: 'Salir',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
  };

  tray.setContextMenu(buildMenu());
  tray.on('double-click', () => {
    if (!mainWindow) createWindow();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.matias.opengravity.cloud');
    registerIpcHandlers();
    createWindow();
    createTray();
  });

  app.on('window-all-closed', () => {
    if (isQuitting && process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else if (mainWindow) {
      mainWindow.show();
    }
  });
}
