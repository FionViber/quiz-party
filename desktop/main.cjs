'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { BankRegistry } = require('./bank-registry.cjs');
const security = require('./security.cjs');

const CHANNELS = ['quiz:get-library', 'quiz:select-banks', 'quiz:remove-bank', 'quiz:reset-banks', 'quiz:save-export', 'quiz:toggle-fullscreen', 'quiz:get-app-info'];

function dataRoot(app, options = {}) {
  if (process.env.QUIZ_DESKTOP_DATA_DIR) return path.resolve(process.env.QUIZ_DESKTOP_DATA_DIR);
  if (options.dataRoot) return path.resolve(options.dataRoot);
  return app.isPackaged ? path.join(path.dirname(app.getPath('exe')), 'QuizParty-data') : path.join(app.getAppPath(), 'private', 'desktop-state');
}

function safeExportName(name) { if (!security.validateExportName(name)) { const error = new Error('Invalid export name.'); error.code = 'invalid-export-name'; throw error; } return name; }

function isTrustedSender(event, window) {
  return Boolean(event && event.sender === window.webContents && event.senderFrame && security.isAppUrl(event.senderFrame.url));
}

function resolveSharedCorePath(app, rendererDir) {
  const packaged = path.join(app.getAppPath(), 'src', 'core.js');
  const dev = path.resolve(app.getAppPath(), '..', 'src', 'core.js');
  return fs.existsSync(packaged) ? packaged : dev;
}

function isAboutUrl(raw) {
  try { const parsed = new URL(raw); return security.isAppUrl(raw) && (parsed.pathname === '/README.html' || parsed.pathname.startsWith('/docs/') || parsed.pathname === '/assets/fonts/LICENSE.txt' || parsed.pathname === '/assets/vendor/html2canvas.LICENSE'); } catch { return false; }
}

function readRuntimeNonce(rendererDir) {
  const runtime = JSON.parse(fs.readFileSync(path.join(rendererDir, 'runtime.json'), 'utf8'));
  if (!runtime || typeof runtime.scriptNonce !== 'string') throw new Error('Missing renderer nonce.');
  return runtime.scriptNonce;
}

function writeExport(root, payload) {
  const name = safeExportName(payload && payload.name);
  const bytes = payload && payload.bytes;
  if (!(Buffer.isBuffer(bytes) || bytes instanceof Uint8Array)) { const error = new Error('Export bytes must be binary.'); error.code = 'invalid-payload'; throw error; }
  const data = Buffer.from(bytes);
  if (data.length > 64 * 1024 * 1024) { const error = new Error('Export is too large.'); error.code = 'payload-too-large'; throw error; }
  const dir = path.join(root, 'exports'); fs.mkdirSync(dir, { recursive: true });
  let output = path.join(dir, name); let i = 1;
  while (fs.existsSync(output)) { const ext = path.extname(name); output = path.join(dir, `${path.basename(name, ext)}-${i++}${ext}`); }
  let fd = null; let created = false;
  try {
    fd = fs.openSync(output, 'wx', 0o600);
    created = true;
    fs.writeFileSync(fd, data);
    fs.closeSync(fd); fd = null;
  } catch (error) {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
    if (created) { try { fs.rmSync(output, { force: true }); } catch {} }
    throw error;
  }
  return { name: path.basename(output), path: output };
}

function rendererDirectory(app, options = {}) {
  return path.resolve(options.rendererDir || process.env.QUIZ_DESKTOP_APP_DIR || (app.isPackaged ? path.join(__dirname, 'app') : path.join(app.getAppPath(), 'private', 'desktop-web')));
}

function verifyRuntimeManifest(rendererDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(rendererDir, 'runtime.json'), 'utf8'));
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  const checked = files.map(item => {
    if (!item || typeof item.path !== 'string' || /[\\\0]/.test(item.path) || item.path.startsWith('/') || item.path.includes('..')) throw new Error('Invalid runtime manifest path.');
    const file = path.resolve(rendererDir, item.path);
    const relative = path.relative(rendererDir, file); if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Runtime manifest escapes renderer root.');
    const real = fs.realpathSync(file); const root = fs.realpathSync(rendererDir); const realRelative = path.relative(root, real); if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) throw new Error('Runtime manifest symlink escapes renderer root.');
    const bytes = fs.readFileSync(real); const sha256 = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== item.sha256 || bytes.length !== item.bytes) throw new Error(`Runtime asset mismatch: ${item.path}`);
    return { path: item.path, sha256, bytes: bytes.length };
  });
  return { version: manifest.version, scriptNonce: manifest.scriptNonce, defaultQuestionCount: manifest.defaultQuestionCount, defaultBankBytes: manifest.defaultBankBytes, files: checked };
}

function createAppRuntime(electron, options = {}) {
  const { app, BrowserWindow, protocol, ipcMain, dialog } = electron;
  const root = dataRoot(app, options);
  for (const suffix of ['', 'profile', 'session', 'logs', 'crash-dumps', 'exports']) fs.mkdirSync(path.join(root, suffix), { recursive: true });
  for (const [name, suffix] of [['userData', ''], ['sessionData', 'session'], ['logs', 'logs'], ['crashDumps', 'crash-dumps']]) {
    app.setPath(name, path.join(root, suffix));
  }
  const profile = path.join(root, 'profile');
  const rendererDir = rendererDirectory(app, options);
  let runtimeConfig = {};
  try { runtimeConfig = JSON.parse(fs.readFileSync(path.join(rendererDir, 'runtime.json'), 'utf8')); } catch {}
  const core = options.core || require(resolveSharedCorePath(app, rendererDir));
  const registry = new BankRegistry({ profilePath: path.join(profile, 'bank-registry.json'), defaultBankBytes: runtimeConfig.defaultBankBytes, defaultQuestionCount: runtimeConfig.defaultQuestionCount, core });
  let mainWindow;
  function registerProtocol() {
    protocol.registerSchemesAsPrivileged([{ scheme: 'quiz-party', privileges: { standard: true, secure: true, supportFetchAPI: true, allowServiceWorkers: false } }]);
  }
  function registerProtocolHandler() {
    protocol.handle('quiz-party', async request => {
      try {
        if (!security.isAppUrl(request.url)) throw new Error('Invalid app URL.');
        const base = rendererDir;
        const parsed = new URL(request.url); if (parsed.pathname === '/') parsed.pathname = '/index.html';
        const file = await security.resolveAssetRealPath(parsed.href, base);
        const stat = fs.statSync(file); const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.license': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' }[path.extname(file).toLowerCase()] || 'application/octet-stream';
        return new Response(fs.createReadStream(file), { headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'Content-Security-Policy': security.makeCsp(readRuntimeNonce(base)) } });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    });
  }
  function resolveAppFile(requestUrl) {
    if (!security.isAppUrl(requestUrl)) throw new Error('Invalid app URL.');
    const base = rendererDir;
    const parsed = new URL(requestUrl); if (parsed.pathname === '/') parsed.pathname = '/index.html';
    return security.resolveAssetPath(parsed.href, base);
  }
  function registerHandlers() {
    for (const channel of CHANNELS) ipcMain.removeHandler(channel);
    const trusted = handler => async (event, value) => {
      if (!isTrustedSender(event, mainWindow)) throw new Error('Untrusted sender.');
      try { return { ok: true, value: await handler(value) }; }
      catch (error) { return { ok: false, error: { code: error.code || 'native-error', message: error.message || 'Native operation failed.', details: error.details } }; }
    };
    ipcMain.handle('quiz:get-library', trusted(() => registry.library()));
    ipcMain.handle('quiz:select-banks', trusted(async ({ mode, language }) => { const labels = { en: ['Select question banks', 'Select'], 'zh-Hans': ['选择题库', '选择'], 'zh-Hant': ['選擇題庫', '選擇'] }; const [title, buttonLabel] = labels[language] || labels.en; const result = await dialog.showOpenDialog(mainWindow, { title, buttonLabel, properties: ['openFile', 'multiSelections'], filters: [{ name: 'JSON question bank', extensions: ['json'] }] }); return result.canceled ? { cancelled: true, library: registry.library() } : registry.select(mode, result.filePaths); }));
    ipcMain.handle('quiz:remove-bank', trusted(id => registry.remove(id)));
    ipcMain.handle('quiz:reset-banks', trusted(() => registry.reset()));
    ipcMain.handle('quiz:save-export', trusted(payload => writeExport(root, payload)));
    ipcMain.handle('quiz:toggle-fullscreen', trusted(() => { mainWindow.setFullScreen(!mainWindow.isFullScreen()); return mainWindow.isFullScreen(); }));
    ipcMain.handle('quiz:get-app-info', trusted(() => ({ version: app.getVersion(), userDataDir: root, offline: true })));
  }
  function createWindow() {
    const icon = path.join(rendererDir, 'favicon.ico');
    mainWindow = new BrowserWindow({ icon, width: 1280, height: 820, minWidth: 800, minHeight: 600, backgroundColor: '#f4efe6', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, devTools: false, backgroundThrottling: false } });
    const guardChild = child => { child.webContents.on('will-navigate', (event, url) => { if (!isAboutUrl(url)) event.preventDefault(); }); child.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false)); if (child.webContents.session.setPermissionCheckHandler) child.webContents.session.setPermissionCheckHandler(() => false); child.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] }, (_details, callback) => callback({ cancel: true })); };
    mainWindow.webContents.setWindowOpenHandler(({ url }) => { if (isAboutUrl(url)) { const child = new BrowserWindow({ icon, parent: mainWindow, width: 900, height: 700, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: false, backgroundThrottling: false } }); guardChild(child); child.loadURL(url); } return { action: 'deny' }; });
    mainWindow.webContents.on('will-navigate', (event, url) => { if (!security.isAppUrl(url)) event.preventDefault(); });
    mainWindow.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    if (mainWindow.webContents.session.setPermissionCheckHandler) mainWindow.webContents.session.setPermissionCheckHandler(() => false);
    mainWindow.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] }, (details, callback) => callback({ cancel: !security.isAllowedRequest(details.url) }));
    mainWindow.loadURL('quiz-party://app/index.html');
    return mainWindow;
  }
  return { root, registry, rendererDir, registerProtocol, registerProtocolHandler, resolveAppFile, registerHandlers, createWindow, getWindow: () => mainWindow };
}

if (require.main === module) {
  const electron = require('electron');
  let runtime;
  try { runtime = createAppRuntime(electron); }
  catch (error) { console.error(error && error.stack || error); electron.app.exit(1); }
  if (runtime && !electron.app.requestSingleInstanceLock()) { electron.app.quit(); } else if (runtime) {
  electron.app.commandLine.appendSwitch('disable-http-cache');
  runtime.registerProtocol();
  electron.app.whenReady().then(async () => {
    electron.app.setName('Quiz Party');
    if (electron.Menu && electron.Menu.setApplicationMenu) electron.Menu.setApplicationMenu(null);
    runtime.registerProtocolHandler();
    runtime.registerHandlers();
    if (process.argv.includes('--self-test')) {
      const manifest = verifyRuntimeManifest(runtime.rendererDir);
      const report = { version: electron.app.getVersion(), offline: true, protocol: 'quiz-party', appIsPackaged: electron.app.isPackaged, electronVersion: process.versions.electron, paths: { root: runtime.root, renderer: runtime.rendererDir }, manifest, library: runtime.registry.library(), windowCount: electron.BrowserWindow.getAllWindows().length, noBrowserWindow: true };
      const reportPath = path.join(runtime.root, 'self-test-report.json'); fs.mkdirSync(runtime.root, { recursive: true }); fs.writeFileSync(reportPath, JSON.stringify(report, null, 2)); return electron.app.quit();
    }
    runtime.createWindow();
  }).catch(error => { console.error(error && error.stack || error); electron.app.exit(1); });
  electron.app.on('window-all-closed', () => electron.app.quit());
  electron.app.on('second-instance', () => { const win = runtime.getWindow(); if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  }
}

module.exports = { CHANNELS, createAppRuntime, isTrustedSender, safeExportName, dataRoot, resolveSharedCorePath, readRuntimeNonce, writeExport, rendererDirectory, verifyRuntimeManifest, isAboutUrl };
