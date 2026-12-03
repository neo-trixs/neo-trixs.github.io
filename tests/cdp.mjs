// 极简 CDP 客户端：无第三方依赖（Node ≥22 原生 WebSocket + fetch）。
// 用途：tests/check_responsive.mjs 需要真实布局引擎；headless 的 --window-size
// 不改布局视口（见 LESSONS L2），所以这里用同源 iframe 定宽，父窗口给足空间。
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

export function chromePath() {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  return null;
}

/** 静态服务器，端口随机。virtual: { '/path.html': '<html>' } 内存路由（探针页用）。 */
export async function serve(root, { virtual = {} } = {}) {
  const server = createServer(async (req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const virt = virtual['/' + rel];
    if (virt !== undefined) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(virt);
      return;
    }
    const file = join(root, normalize(rel));
    if (!file.startsWith(root)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    try {
      const buf = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(buf);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((r) => server.close(r)),
    virtual: (path, html) => {
      virtual[path] = html;
    },
  };
}

class CdpConnection {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method).delete(fn);
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

/** 启动 headless Chrome，返回 { cdp, page, close }；page.evaluate(expr) 求值并 JSON 往返。 */
export async function launch() {
  const exe = chromePath();
  if (!exe) throw new Error('no Chrome/Chromium found (checked: ' + CHROME_CANDIDATES.join(', ') + ')');
  const profile = await mkdtemp(join(tmpdir(), 'nt-cdp-'));
  const proc = spawn(
    exe,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profile,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--hide-scrollbars',
      // 外链字体（Google Fonts）会让 load 事件拖到超时：解析到黑洞地址，请求立即失败
      '--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1:9,MAP fonts.gstatic.com 127.0.0.1:9',
      '--window-size=1600,1200',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('chrome did not report a devtools port in 20s')), 20000);
    proc.stderr.on('data', (d) => {
      buf += d.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error('chrome exited early, code ' + code + '\n' + buf.slice(-500)));
    });
  });

  const httpBase = wsUrl.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/browser\/.*$/, '');
  let pageWs = null;
  for (let i = 0; i < 50 && !pageWs; i++) {
    const list = await fetch(httpBase + '/json/list').then((r) => r.json()).catch(() => []);
    const page = list.find((t) => t.type === 'page');
    if (page) pageWs = page.webSocketDebuggerUrl;
    else await new Promise((r) => setTimeout(r, 100));
  }
  if (!pageWs) throw new Error('no page target');

  const sock = new WebSocket(pageWs);
  await new Promise((resolve, reject) => {
    sock.addEventListener('open', resolve, { once: true });
    sock.addEventListener('error', reject, { once: true });
  });
  const cdp = new CdpConnection(sock);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  const page = {
    async goto(url) {
      const loaded = new Promise((r) => {
        const off = cdp.on('Page.loadEventFired', () => {
          off();
          r();
        });
      });
      await cdp.send('Page.navigate', { url });
      // 兜底：外链资源再慢也不让门挂住（DOM 已经可用，测量不依赖字体加载完成）
      await Promise.race([loaded, new Promise((r) => setTimeout(r, 8000))]);
    },
    async evaluate(expression) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(() => { ${expression} })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.exceptionDetails) {
        throw new Error('evaluate failed: ' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
      }
      return res.result.value;
    },
    async screenshot(clip) {
      const res = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: true } : {}),
      });
      return Buffer.from(res.data, 'base64');
    },
  };

  return {
    cdp,
    page,
    close: async () => {
      cdp.close();
      proc.kill('SIGKILL');
      await rm(profile, { recursive: true, force: true }).catch(() => {});
    },
  };
}
