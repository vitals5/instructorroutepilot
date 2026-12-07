import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface HttpProxyResponse {
  ok: boolean;
  status: number;
  statusText: string;
  bodyText: string;
  error?: string;
}

function writeFileAtomic(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, content, 'utf8');
  fs.renameSync(tempPath, filePath);
}

function registerIpcHandlers(): void {
  ipcMain.handle(
    'net:fetchOsmJson',
    async (_event, url: string): Promise<HttpProxyResponse> => {
      if (typeof url !== 'string' || !url.startsWith('https://')) {
        return {
          ok: false,
          status: 400,
          statusText: 'Invalid URL',
          bodyText: '',
          error: 'Nur HTTPS-Anfragen erlaubt.',
        };
      }
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': 'InstructorRoutePilot/1.0',
          },
          signal: AbortSignal.timeout(10_000),
        });
        const bodyText = await res.text();
        return {
          ok: res.ok,
          status: res.status,
          statusText: res.statusText,
          bodyText,
        };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          statusText: 'Network Error',
          bodyText: '',
          error: err instanceof Error ? err.message : 'Netzwerkfehler bei OSM/OSRM',
        };
      }
    },
  );

  ipcMain.handle(
    'dialog:saveFile',
    async (
      event,
      options: {
        defaultPath: string;
        filters: Array<{ name: string; extensions: string[] }>;
        content: string;
      },
    ): Promise<{ canceled: boolean; filePath?: string; error?: string }> => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
      try {
        const result = win
          ? await dialog.showSaveDialog(win, {
              defaultPath: options.defaultPath,
              filters: options.filters,
            })
          : await dialog.showSaveDialog({
              defaultPath: options.defaultPath,
              filters: options.filters,
            });
        if (result.canceled || !result.filePath) {
          return { canceled: true };
        }
        writeFileAtomic(result.filePath, options.content);
        return { canceled: false, filePath: result.filePath };
      } catch (err) {
        return {
          canceled: false,
          error: err instanceof Error ? err.message : 'Datei konnte nicht gespeichert werden',
        };
      }
    },
  );
}

function createWindow(): void {
  const iconPath = path.join(__dirname, '../dist/icons/icon-512.png');
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'Fahrschulen RoutePilot — KI-Fahrtenplanung & Portal',
    backgroundColor: '#F8FAFC',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      /^webcal:/i.test(url) ||
      /^mailto:/i.test(url)
    ) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (/^(webcal|mailto):/i.test(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
