import { createServer } from 'node:http';
import { pipeline } from 'node:stream/promises';

const upstream = URL.parse(process.env.RACE_MCP_UPSTREAM ?? '');
const local = !process.env.ALPIC_HOST && upstream?.hostname === '127.0.0.1';
if (!upstream || (upstream.protocol !== 'https:' && !(local && upstream.protocol === 'http:')) ||
    upstream.pathname !== '/mcp' || upstream.search || upstream.hash || upstream.username || upstream.password) {
  throw new Error('Set RACE_MCP_UPSTREAM to the race backend’s HTTPS /mcp endpoint.');
}

const requestHeaders = ['accept', 'content-type', 'mcp-protocol-version', 'mcp-session-id',
  'mcp-method', 'mcp-name', 'last-event-id'];
const responseHeaders = ['allow', 'content-type', 'mcp-protocol-version', 'mcp-session-id', 'retry-after'];
const methods = ['POST', 'GET', 'DELETE'];

const server = createServer(async (request, response) => {
  if (request.url !== '/mcp') {
    response.writeHead(404).end();
    return;
  }
  if (!methods.includes(request.method)) {
    response.writeHead(405, { Allow: methods.join(', ') }).end();
    return;
  }

  const headers = new Headers();
  for (const name of requestHeaders) {
    const value = request.headers[name];
    if (typeof value === 'string') headers.set(name, value);
  }
  const client = new AbortController();
  response.once('close', () => client.abort());
  const signal = AbortSignal.any([client.signal, AbortSignal.timeout(28_000)]);

  try {
    const result = await fetch(upstream, {
      method: request.method,
      headers,
      body: request.method === 'POST' ? request : undefined,
      duplex: 'half',
      redirect: 'error',
      signal,
    });
    for (const name of responseHeaders) {
      const value = result.headers.get(name);
      if (value !== null) response.setHeader(name, value);
    }
    response.writeHead(result.status, { 'Cache-Control': 'no-store' });
    if (result.body) await pipeline(result.body, response, { signal });
    else response.end();
  } catch {
    if (client.signal.aborted) return;
    if (response.headersSent) response.destroy();
    else response.writeHead(signal.aborted ? 504 : 502, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
      .end('The race backend is unavailable. Try again shortly.');
  }
});

server.listen(Number(process.env.PORT ?? 3000), local ? '127.0.0.1' : '0.0.0.0');
