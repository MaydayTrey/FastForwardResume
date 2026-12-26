import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { contract } from '@ffr/contract';
import type { Handlers, Method } from '@ffr/contract';
import { CoreError } from '@ffr/core';

const MAX_BODY_BYTES = 8_000_000; // room for a 5 MB resume sent as base64

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

export interface AppOptions<Ctx> {
  handlers: Handlers<Ctx>;
  /** Resolves who is asking. The local shell always answers with the one local owner. */
  context: (req: IncomingMessage) => Promise<Ctx>;
  /** Host names this server answers to, e.g. ["localhost:4310", "127.0.0.1:4310"]. */
  allowedHosts: () => string[];
  /** Folder holding the built interface. Omit to serve the API only. */
  staticDirectory?: string;
  /** RR-44: true when the pairing code the browser helper sent is the one this installation holds. Without it the helper is refused. */
  helperPaired?: (code: string | undefined) => Promise<boolean>;
}

/** The only routes the browser helper may call, and only with the pairing code. */
const HELPER_PATHS = new Set(['/api/extension/fill', '/api/extension/listing', '/api/extension/resume', '/api/extension/answers']);
const isHelperOrigin = (origin: string | undefined): origin is string => origin !== undefined && /^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(origin);

type AnyHandler = (input: unknown, ctx: unknown) => Promise<unknown>;

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new HttpError(415, 'unsupported_media_type', 'Send JSON.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'too_large', 'Request is too large.');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body is not valid JSON.');
  }
}

/**
 * The local server holds an API key, so it only answers requests addressed to
 * itself and, for changes, only those made by its own pages. This stops another
 * website open in the same browser from reaching it.
 */
function guard(req: IncomingMessage, allowedHosts: string[], pathname: string): void {
  const host = req.headers.host ?? '';
  if (!allowedHosts.includes(host)) throw new HttpError(403, 'forbidden_host', 'Unknown host.');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    // The browser helper is the one outside caller, on its own routes; its pairing code is checked next.
    if (isHelperOrigin(origin) && HELPER_PATHS.has(pathname)) return;
    if (origin !== undefined && !allowedHosts.some((h) => origin === `http://${h}`)) {
      throw new HttpError(403, 'forbidden_origin', 'Requests from other sites are not accepted.');
    }
  }
}

async function serveStatic(directory: string, pathname: string, res: ServerResponse): Promise<void> {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
  let file = join(directory, relative);
  if (!file.startsWith(directory + sep) && file !== directory) throw new HttpError(404, 'not_found', 'Not found.');
  const info = await stat(file).catch(() => undefined);
  if (!info?.isFile()) {
    // Unknown paths without an extension are interface routes: serve the page.
    if (extname(relative) !== '') throw new HttpError(404, 'not_found', 'Not found.');
    file = join(directory, 'index.html');
    if (!(await stat(file).catch(() => undefined))) {
      throw new HttpError(404, 'interface_not_built', 'The interface has not been built. Run "npm start".');
    }
  }
  const hashed = relative.startsWith(`assets${sep}`);
  res.writeHead(200, {
    'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
}

export function createApp<Ctx>(options: AppOptions<Ctx>) {
  const routes = new Map<string, keyof typeof contract>();
  for (const [name, r] of Object.entries(contract)) {
    routes.set(`${r.method} ${r.path}`, name as keyof typeof contract);
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const { pathname } = new URL(req.url ?? '/', 'http://local');
      guard(req, options.allowedHosts(), pathname);
      const method = (req.method ?? 'GET') as Method;
      const origin = req.headers.origin;
      if (isHelperOrigin(origin) && HELPER_PATHS.has(pathname)) {
        // Answered to that helper only, so its own requests are not held up by the browser.
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
        if (req.method === 'OPTIONS') {
          res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, x-ffr-pairing', 'access-control-max-age': '600' });
          res.end();
          return;
        }
        const code = req.headers['x-ffr-pairing'];
        if (!options.helperPaired || !(await options.helperPaired(typeof code === 'string' ? code : undefined))) {
          throw new HttpError(403, 'not_paired', 'The browser helper is not paired with this app. Copy the pairing code from the Setup page into the helper.');
        }
      }

      if (pathname.startsWith('/api/')) {
        const name = routes.get(`${method} ${pathname}`);
        if (!name) throw new HttpError(404, 'not_found', 'No such API route.');
        const route = contract[name];
        const raw = method === 'GET' ? {} : await readJsonBody(req);
        const input = route.input.safeParse(raw);
        if (!input.success) throw new HttpError(400, 'invalid_request', 'The request does not match the API contract.');
        const handler = options.handlers[name] as AnyHandler;
        const result = await handler(input.data, await options.context(req));
        // Validate on the way out as well: nothing off-contract reaches the interface.
        sendJson(res, 200, route.output.parse(result));
        return;
      }

      if (method !== 'GET' || !options.staticDirectory) throw new HttpError(404, 'not_found', 'Not found.');
      await serveStatic(options.staticDirectory, pathname, res);
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
      } else if (err instanceof HttpError) {
        sendJson(res, err.status, { error: { code: err.code, message: err.message } });
      } else if (err instanceof CoreError) {
        sendJson(res, err.code === 'not_found' ? 404 : 422, { error: { code: err.code, message: err.message } });
      } else {
        console.error(err);
        sendJson(res, 500, { error: { code: 'internal_error', message: 'Something went wrong.' } });
      }
    }
  };
}
