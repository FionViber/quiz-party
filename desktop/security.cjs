'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');

const APP_ORIGIN = 'quiz-party://app';

function asUrl(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || /[\u0000\r\n]/.test(raw)) return null;
  // URL() trims surrounding ASCII whitespace; security decisions must not do that.
  if (raw !== raw.trim()) return null;
  try { return new URL(raw); } catch { return null; }
}

function sameAppOrigin(url) {
  return url.protocol === 'quiz-party:' && url.hostname === 'app' &&
    url.port === '' && url.username === '' && url.password === '' &&
    url.pathname.startsWith('/');
}

/** Navigation policy: only a valid URL on the app's exact origin and a path. */
function isAppUrl(raw) {
  const url = asUrl(raw);
  return !!url && sameAppOrigin(url) && url.pathname.startsWith('/') && !url.pathname.includes('\\') &&
    !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(raw) &&
    !/%(?:25|2e|2f|5c|00)/i.test(raw);
}

/** Resource policy: app URLs plus inert local data/blob resources. */
function isAllowedRequest(raw) {
  const url = asUrl(raw);
  if (!url) return false;
  if (isAppUrl(raw)) return true;
  if (url.protocol === 'data:') return true;
  if (url.protocol === 'blob:') {
    // Blob URLs inherit the creator origin. Do not permit blobs created by a remote origin.
    return isAppUrl(url.href.slice('blob:'.length));
  }
  return false;
}

function decodePathname(rawPath) {
  if (/[\u0000\\]/.test(rawPath) || /%(?:25|2e|2f|5c|00)/i.test(rawPath)) {
    throw new Error('unsafe asset path');
  }
  let decoded = rawPath;
  for (let i = 0; i < 3; i += 1) {
    let next;
    try { next = decodeURIComponent(decoded); } catch { throw new Error('malformed asset path'); }
    if (next === decoded) break;
    decoded = next;
  }
  if (decoded.includes('\u0000') || decoded.includes('\\')) throw new Error('unsafe asset path');
  return decoded;
}

/** Resolve a renderer-relative app URL without allowing traversal or an absolute escape. */
function resolveAssetPath(raw, rendererRoot) {
  if (typeof rendererRoot !== 'string' || !path.isAbsolute(rendererRoot)) throw new Error('invalid renderer root');
  const url = asUrl(raw);
  if (!url || !sameAppOrigin(url)) throw new Error('asset URL must use app origin');
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(raw) || /%(?:25|2e|2f|5c|00)/i.test(raw)) throw new Error('unsafe asset path');
  const pathname = decodePathname(url.pathname);
  const segments = pathname.split('/');
  if (segments.some((part) => part === '..' || part === '.' || /^[A-Za-z]:$/.test(part)) || /^[A-Za-z]:/.test(pathname) || pathname.startsWith('//')) {
    throw new Error('unsafe asset path');
  }
  const root = path.resolve(rendererRoot);
  const candidate = path.resolve(root, `.${pathname}`);
  const relative = path.relative(root, candidate);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('asset path escapes renderer root');
  }
  return candidate;
}

/** Resolve and realpath-check an asset, preventing symlink escape from rendererRoot. */
async function resolveAssetRealPath(raw, rendererRoot) {
  const root = await fs.realpath(rendererRoot);
  const candidate = await fs.realpath(resolveAssetPath(raw, root));
  const relative = path.relative(root, candidate);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('asset realpath escapes renderer root');
  }
  return candidate;
}

function makeCsp(nonce) {
  if (typeof nonce !== 'string' || !/^[A-Za-z0-9+/_-]+$/.test(nonce)) throw new Error('invalid CSP nonce');
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "frame-src 'self' about:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'"
  ].join('; ');
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
function validateExportName(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 120 ||
      name !== name.trim() || /[\u0000-\u001f\u007f]/.test(name) || /[\\/:*?"<>|]/.test(name) ||
      name === '.' || name === '..' || name.endsWith('.') || name.endsWith(' ') || RESERVED.test(name)) return false;
  const ext = path.extname(name).toLowerCase();
  return ext === '.json' || ext === '.png';
}

module.exports = { APP_ORIGIN, isAppUrl, isAllowedRequest, resolveAssetPath, resolveAssetRealPath, makeCsp, validateExportName };
