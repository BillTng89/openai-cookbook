import { WebSocket, WebSocketServer } from 'ws';

const localOrigins = new Set(['http://localhost:3000', 'http://127.0.0.1:3000']);
const maxQueuedMessages = 64;

export class RealtimeRelay {
  constructor(apiKey, model) {
    this.apiKey = apiKey;
    this.model = model;
  }

  listen(port) {
    const server = new WebSocketServer({ host: '127.0.0.1', port, maxPayload: 1024 * 1024 });
    server.on('connection', (browser, request) => this.connect(browser, request));
    console.log('[RealtimeRelay] Listening on ws://127.0.0.1:' + port);
  }

  connect(browser, request) {
    if (request.url !== '/' || !localOrigins.has(request.headers.origin)) {
      browser.close(1008, 'Connect from the local speaker app');
      return;
    }

    const url = new URL('wss://api.openai.com/v1/realtime');
    url.searchParams.set('model', this.model);
    const upstream = new WebSocket(url, {
      headers: { Authorization: 'Bearer ' + this.apiKey },
      handshakeTimeout: 10_000,
      maxPayload: 8 * 1024 * 1024,
    });

    const queued = [];
    browser.on('message', (data, isBinary) => {
      if (isBinary) {
        browser.close(1003, 'Expected a Realtime text event');
      } else if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(data, { binary: false });
      } else if (upstream.readyState === WebSocket.CONNECTING && queued.length < maxQueuedMessages) {
        queued.push(data);
      } else {
        browser.close(1011, 'Realtime upstream is not ready');
      }
    });
    upstream.on('open', () => {
      for (const data of queued) upstream.send(data, { binary: false });
      queued.length = 0;
    });
    upstream.on('message', (data) => {
      if (browser.readyState === WebSocket.OPEN) browser.send(data, { binary: false });
    });

    browser.on('close', () => upstream.close());
    browser.on('error', () => upstream.close());
    upstream.on('close', () => browser.close());
    upstream.on('error', () => browser.close(1011, 'Realtime upstream failed'));
  }
}
