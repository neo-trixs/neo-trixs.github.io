// neox-site-data — Cloudflare Worker + D1 data server for neox.loc.cc / neo-trixs.github.io
// Routes:
//   GET  /health                      liveness + db reachability
//   POST /api/visit                   record a page view, return counters
//   GET  /api/stats                   aggregate counters (public)
//   POST /api/message                 store a contact message
//   GET  /api/messages                list messages (Authorization: Bearer ADMIN_TOKEN)
//   DELETE /api/messages/:id          delete one message (admin)

const ALLOWED_ORIGINS = [
  'https://neox.loc.cc',
  'https://neo-trixs.github.io',
  'http://neox.loc.cc',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

function cors(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body, status = 200, origin = '') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(origin) },
  });
}

const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const utf8 = new TextEncoder();

async function sha256hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', utf8.encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function clamp(s, n) {
  return typeof s === 'string' ? s.slice(0, n) : '';
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const p = url.pathname;

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });

    try {
      if (p === '/health' && req.method === 'GET') {
        const row = await env.DB.prepare('SELECT 1 AS ok').first();
        return json({ ok: row?.ok === 1, service: 'neox-site-data', db: 'd1', ts: nowIso() }, 200, origin);
      }

      if (p === '/api/visit' && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const path = clamp(body.path || url.searchParams.get('path') || '/', 200);
        const referer = clamp(body.referrer || '', 300);
        const ua = clamp(req.headers.get('User-Agent') || '', 200);
        const country = (req.cf && req.cf.country) || null;
        await env.DB.prepare('INSERT INTO visits (ts, path, referer, country, ua) VALUES (?,?,?,?,?)')
          .bind(nowIso(), path, referer, country, ua)
          .run();
        const today = nowIso().slice(0, 10);
        const t = await env.DB.prepare('SELECT COUNT(*) AS n FROM visits WHERE ts >= ?').bind(`${today} 00:00:00`).first();
        const a = await env.DB.prepare('SELECT COUNT(*) AS n FROM visits').first();
        return json({ ok: true, visits_today: t.n, visits_total: a.n }, 200, origin);
      }

      if (p === '/api/stats' && req.method === 'GET') {
        const today = nowIso().slice(0, 10);
        const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM visits').first();
        const td = await env.DB.prepare('SELECT COUNT(*) AS n FROM visits WHERE ts >= ?').bind(`${today} 00:00:00`).first();
        const byPath = await env.DB.prepare('SELECT path, COUNT(*) AS n FROM visits GROUP BY path ORDER BY n DESC LIMIT 10').all();
        const byCountry = await env.DB.prepare("SELECT COALESCE(country,'??') AS country, COUNT(*) AS n FROM visits GROUP BY country ORDER BY n DESC LIMIT 10").all();
        const msg = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages').first();
        return json({ ok: true, visits: { total: total.n, today: td.n }, messages: msg.n, top_paths: byPath.results, top_countries: byCountry.results }, 200, origin);
      }

      if (p === '/api/message' && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const text = clamp((body.body || '').trim(), 4000);
        if (text.length < 2) return json({ ok: false, error: 'body too short' }, 400, origin);
        const ip = req.headers.get('CF-Connecting-IP') || '0.0.0.0';
        const ipHash = (await sha256hex(ip)).slice(0, 16);
        const hourAgo = new Date(Date.now() - 3600e3).toISOString().replace('T', ' ').slice(0, 19);
        const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE ip_hash = ? AND ts >= ?').bind(ipHash, hourAgo).first();
        if (recent.n >= 5) return json({ ok: false, error: 'rate limited, try later' }, 429, origin);
        const r = await env.DB.prepare('INSERT INTO messages (ts, name, email, body, path, ip_hash) VALUES (?,?,?,?,?,?)')
          .bind(nowIso(), clamp(body.name || '', 100), clamp(body.email || '', 200), text, clamp(body.path || '', 200), ipHash)
          .run();
        return json({ ok: true, id: r.meta.last_row_id }, 201, origin);
      }

      if (p === '/api/messages' && req.method === 'GET') {
        const auth = req.headers.get('Authorization') || '';
        if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) return json({ ok: false, error: 'unauthorized' }, 401, origin);
        const rows = await env.DB.prepare('SELECT id, ts, name, email, body, path FROM messages ORDER BY id DESC LIMIT 100').all();
        return json({ ok: true, messages: rows.results }, 200, origin);
      }

      const mDel = p.match(/^\/api\/messages\/(\d+)$/);
      if (mDel && req.method === 'DELETE') {
        const auth = req.headers.get('Authorization') || '';
        if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) return json({ ok: false, error: 'unauthorized' }, 401, origin);
        await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(Number(mDel[1])).run();
        return json({ ok: true }, 200, origin);
      }

      return json({ ok: false, error: 'not found' }, 404, origin);
    } catch (e) {
      return json({ ok: false, error: String(e && e.message ? e.message : e) }, 500, origin);
    }
  },
};
