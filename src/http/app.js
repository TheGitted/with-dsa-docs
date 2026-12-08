import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import {
  extname,
  isAbsolute,
  relative,
  resolve,
  sep
} from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { createRouter } from './router.js';
import { setSecurityHeaders } from './securityHeaders.js';

const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));
const MAX_REQUEST_BYTES = 1024 * 1024;
const ERROR_STATUSES = new Map([
  ['VALIDATION', 400],
  ['INVALID_JSON', 400],
  ['PAYLOAD_TOO_LARGE', 413],
  ['UNAUTHENTICATED', 401],
  ['INVALID_CREDENTIALS', 401],
  ['RATE_LIMITED', 429],
  ['BOOKING_EXPIRED', 410],
  ['OFFER_EXPIRED', 410],
  ['INVALID', 400],
  ['NOT_FOUND', 404],
  ['PAYMENT_DECLINED', 402],
  ['REFUND_FAILED', 502],
  ['DUPLICATE_SCAN', 409],
  ['EVENT_STARTED', 409],
  ['FORBIDDEN', 403],
  ['CONFLICT', 409],
  ['EMAIL_TAKEN', 409],
  ['NOT_SOLD_OUT', 409],
  ['ALREADY_ON_WAITLIST', 409],
  ['SOLD_OUT', 409],
  ['INVALID_STATE', 409],
  ['INVALID_TRANSITION', 409],
  ['ALREADY_CANCELLED', 409],
  ['INVARIANT', 500]
]);
const CONTENT_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8']
]);

export function createApp(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new DomainError('VALIDATION', 'App options must be an object');
  }

  const router = options.router ?? createRouter();
  const publicDir = options.publicDir ?? DEFAULT_PUBLIC_DIR;

  if (typeof router.match !== 'function' || typeof publicDir !== 'string') {
    throw new DomainError('VALIDATION', 'A router and public directory path are required');
  }

  return createServer((request, response) => {
    setSecurityHeaders(response);
    handleRequest(request, response, router, publicDir).catch((error) => {
      sendError(response, error);
    });
  });
}

async function handleRequest(request, response, router, publicDir) {
  let url;

  try {
    url = new URL(request.url, 'http://localhost');
  } catch {
    throw new DomainError('VALIDATION', 'Request URL is invalid');
  }

  const method = request.method.toUpperCase();

  if (method === 'GET' && url.pathname === '/health') {
    sendJson(response, 200, { status: 'ok' });
    return;
  }

  const body = await readRequestBody(request);
  const match = router.match(method, url.pathname);

  if (match) {
    const result = await match.handler({
      request,
      params: match.params,
      query: Object.fromEntries(url.searchParams),
      body
    });
    const hasResponseDescriptor = (
      result
      && typeof result === 'object'
      && Number.isInteger(result.status)
      && Object.hasOwn(result, 'body')
    );
    const status = hasResponseDescriptor ? result.status : 200;
    const responseBody = hasResponseDescriptor ? result.body : result ?? null;

    if (status < 200 || status > 599) {
      throw new DomainError('INVARIANT', 'Route returned an invalid HTTP status');
    }

    sendJson(response, status, responseBody);
    return;
  }

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    throw new DomainError('NOT_FOUND', 'API route not found');
  }

  if (method === 'GET' || method === 'HEAD') {
    await serveStatic(url.pathname, method, response, publicDir);
    return;
  }

  throw new DomainError('NOT_FOUND', 'Resource not found');
}

async function readRequestBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') {
    return undefined;
  }

  const chunks = [];
  let totalBytes = 0;
  let tooLarge = false;

  for await (const chunk of request) {
    totalBytes += chunk.length;

    if (totalBytes > MAX_REQUEST_BYTES) {
      tooLarge = true;
      chunks.length = 0;
    } else if (!tooLarge) {
      chunks.push(chunk);
    }
  }

  if (tooLarge) {
    throw new DomainError('PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size');
  }

  if (totalBytes === 0) {
    return undefined;
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new DomainError('INVALID_JSON', 'Request body must contain valid JSON');
  }
}

async function serveStatic(pathname, method, response, publicDir) {
  let decodedPath;

  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    throw new DomainError('VALIDATION', 'Request path contains invalid encoding');
  }

  if (decodedPath.includes('\0')) {
    throw new DomainError('VALIDATION', 'Request path is invalid');
  }

  const publicRoot = await resolveRealPath(publicDir);
  const relativePath = decodedPath.replace(/^[/\\]+/, '') || 'index.html';
  const candidate = resolve(publicRoot, relativePath);

  if (!isWithin(publicRoot, candidate)) {
    throw new DomainError('NOT_FOUND', 'Resource not found');
  }

  let filePath = await resolveRealPath(candidate);

  if (!isWithin(publicRoot, filePath)) {
    throw new DomainError('NOT_FOUND', 'Resource not found');
  }

  let fileInfo = await getFileInfo(filePath);

  if (fileInfo.isDirectory()) {
    filePath = await resolveRealPath(resolve(filePath, 'index.html'));

    if (!isWithin(publicRoot, filePath)) {
      throw new DomainError('NOT_FOUND', 'Resource not found');
    }

    fileInfo = await getFileInfo(filePath);
  }

  if (!fileInfo.isFile()) {
    throw new DomainError('NOT_FOUND', 'Resource not found');
  }

  const contents = await readFile(filePath);
  response.statusCode = 200;
  response.setHeader('Content-Type', CONTENT_TYPES.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream');
  response.setHeader('Content-Length', contents.length);
  response.end(method === 'HEAD' ? undefined : contents);
}

async function resolveRealPath(path) {
  try {
    return await realpath(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new DomainError('NOT_FOUND', 'Resource not found');
    }

    throw error;
  }
}

async function getFileInfo(path) {
  try {
    return await stat(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new DomainError('NOT_FOUND', 'Resource not found');
    }

    throw error;
  }
}

function isWithin(root, candidate) {
  const pathFromRoot = relative(root, candidate);
  return (
    pathFromRoot === ''
    || (pathFromRoot !== '..'
      && !pathFromRoot.startsWith(`..${sep}`)
      && !isAbsolute(pathFromRoot))
  );
}

function sendJson(response, status, body) {
  const contents = Buffer.from(JSON.stringify(body));
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Content-Length', contents.length);
  response.end(contents);
}

function sendError(response, error) {
  if (response.destroyed) {
    return;
  }

  if (response.headersSent) {
    response.destroy();
    return;
  }

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Internal server error';

  if (error instanceof DomainError) {
    status = ERROR_STATUSES.get(error.code) ?? 400;

    if (status < 500) {
      code = error.code;
      message = error.message;
    }
  }

  sendJson(response, status, { error: { code, message } });
}
