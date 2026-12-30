import {createReadStream, existsSync, statSync} from 'node:fs';
import {createServer} from 'node:http';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {extname, join, normalize, resolve, sep} from 'node:path';
import {createApi, HttpError} from './api.ts';
import {openDatabase} from './db.ts';
import {startReminders} from './reminders.ts';

/**
 * Shitwise server: the SQLite backend of the web app, plus (optionally) the
 * built PWA from dist/. Configuration is read from the environment:
 *
 *   PORT                            default 8787
 *   HOST                            default 0.0.0.0
 *   SHITWISE_DB                     default ./data/shitwise.db
 *   SHITWISE_STATIC_DIR             default ./dist (served when it exists)
 *   SHITWISE_TRIP_CREATION_PASSWORD required to create trips
 *   SHITWISE_CORS_ORIGIN            only when the app is served from elsewhere
 *   WEB_PUSH_CONTACT / WEB_PUSH_PUBLIC_KEY / WEB_PUSH_PRIVATE_KEY  reminders
 */

const env = process.env;
const port = Number(env.PORT ?? 8787);
const host = env.HOST ?? '0.0.0.0';
const staticDir = resolve(env.SHITWISE_STATIC_DIR ?? 'dist');
const corsOrigin = env.SHITWISE_CORS_ORIGIN;
const maxBody = 64 * 1024;

const db = openDatabase(resolve(env.SHITWISE_DB ?? 'data/shitwise.db'));
const api = createApi(db, {
  tripCreationPassword: env.SHITWISE_TRIP_CREATION_PASSWORD || undefined,
});

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function send(response: ServerResponse, status: number, body?: unknown) {
  response.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  });
  response.end(body === undefined ? '' : JSON.stringify(body));
}

function readBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((done, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBody) {
        fail(new HttpError(413, 'Request too large.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        done(undefined);
        return;
      }
      try {
        done(JSON.parse(raw));
      } catch {
        fail(new HttpError(400, 'Invalid JSON.'));
      }
    });
    request.on('error', fail);
  });
}

async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
) {
  try {
    const body =
      request.method === 'GET' || request.method === 'HEAD'
        ? undefined
        : await readBody(request);
    const result = api.handle({
      method: request.method ?? 'GET',
      path: url.pathname
        .split('/')
        .filter(Boolean)
        .slice(1)
        .map(decodeURIComponent),
      query: url.searchParams,
      body,
      headers: request.headers,
    });
    send(response, 200, result ?? {});
  } catch (failure) {
    if (failure instanceof HttpError) {
      send(response, failure.status, {
        message: failure.message,
        code: failure.code,
      });
    } else {
      console.error(failure);
      send(response, 500, {message: 'Something went wrong on the server.'});
    }
  }
}

function serveStatic(response: ServerResponse, url: URL) {
  if (!existsSync(staticDir)) {
    response.writeHead(404, {'content-type': 'text/plain'});
    response.end(
      'Shitwise API is running. Build the web app (npm run build:web) to serve it here.',
    );
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  let file = normalize(join(staticDir, pathname));
  if (file !== staticDir && !file.startsWith(staticDir + sep)) {
    response.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    // Client-side routes fall back to the app shell.
    file = join(staticDir, 'index.html');
  }
  const type = types[extname(file)] ?? 'application/octet-stream';
  response.writeHead(200, {
    'content-type': type,
    'cache-control': /\/assets\//.test(file)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  });
  createReadStream(file).pipe(response);
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (corsOrigin) {
    response.setHeader('access-control-allow-origin', corsOrigin);
    response.setHeader(
      'access-control-allow-headers',
      'authorization, content-type',
    );
    response.setHeader('access-control-allow-methods', 'GET, POST, DELETE');
    response.setHeader('vary', 'origin');
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }
  }
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    handleApi(request, response, url);
  } else if (request.method === 'GET' || request.method === 'HEAD') {
    serveStatic(response, url);
  } else {
    response.writeHead(405).end();
  }
});

server.listen(port, host, () => {
  console.log(
    `Shitwise server on http://${host}:${port} (database ${
      env.SHITWISE_DB ?? 'data/shitwise.db'
    })`,
  );
  if (env.SHITWISE_TRIP_CREATION_PASSWORD) {
    console.log(
      `Trip creation password loaded (${env.SHITWISE_TRIP_CREATION_PASSWORD.length} characters).`,
    );
  } else {
    console.warn(
      'SHITWISE_TRIP_CREATION_PASSWORD is not set: creating trips is disabled.',
    );
  }
});

if (
  env.WEB_PUSH_PUBLIC_KEY &&
  env.WEB_PUSH_PRIVATE_KEY &&
  env.WEB_PUSH_CONTACT
) {
  startReminders(db, {
    subject: env.WEB_PUSH_CONTACT,
    publicKey: env.WEB_PUSH_PUBLIC_KEY,
    privateKey: env.WEB_PUSH_PRIVATE_KEY,
  }).then(timer => timer && console.log('Push reminders enabled.'));
} else {
  console.log('Push reminders disabled (set WEB_PUSH_* to enable).');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}
