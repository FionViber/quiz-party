import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Both distributions embed the same compiled game. Temporary files remain in
// the project workspace rather than the operating system's global temp folder.
export function buildOfflinePage(sourceRoot, { nonce, aboutDestination } = {}) {
  const source = path.resolve(sourceRoot);
  const base = path.resolve(source, '..', 'work', 'offline-build');
  if (nonce !== undefined && !/^[A-Za-z0-9_-]{16,80}$/.test(nonce)) throw new Error('Invalid script nonce');
  fs.mkdirSync(base, { recursive: true });
  const temporary = fs.mkdtempSync(path.join(base, 'page-'));
  const relative = path.relative(base, temporary);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Invalid build directory');
  try {
    execFileSync(process.env.PYTHON || 'python', [path.join(source, 'tools/package.py'), '--output', temporary], {
      cwd: source, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024
    });
    if (aboutDestination) fs.copyFileSync(path.join(temporary, 'README.html'), aboutDestination);
    const inline = file => fs.readFileSync(path.join(temporary, file), 'utf8').replace(/<\/script/gi, '<\\/script');
    const script = file => '<script' + (nonce ? ' nonce="' + nonce + '"' : '') + '>' + inline(file) + '</script>';
    return fs.readFileSync(path.join(temporary, 'index.html'), 'utf8')
      .replace(/^[ \t]*<link rel="(?:apple-touch-icon|manifest)"[^>]*>\r?\n/gm, '')
      .replace(/<script[^>]+src="assets\/questions\.js[^"]*"[^>]*><\/script>/g, () => script('assets/questions.js'))
      .replace(/<script[^>]+src="assets\/vendor\/html2canvas\.min\.js[^"]*"[^>]*><\/script>/g, () => script('assets/vendor/html2canvas.min.js'))
      .replace(/<script[^>]+src="assets\/game\.js[^"]*"[^>]*><\/script>/g, () => script('assets/game.js'))
      .replace(/<link[^>]+href="assets\/game\.css[^"]*"[^>]*>/g,
        () => '<style>' + fs.readFileSync(path.join(temporary, 'assets/game.css'), 'utf8').replaceAll('../assets/', 'assets/') + '</style>');
  } finally {
    if (path.relative(base, path.resolve(temporary)) !== relative) throw new Error('Build cleanup path changed');
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}
