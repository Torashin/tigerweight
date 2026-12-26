import { createServer } from 'node:http';
import { sha256 } from './util.mjs';

export const html = (title, body, script = '') =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><nav><a href="/">Home</a></nav><h1>${title}</h1>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const type = req.headers['content-type'] || '';
  if (type.includes('json')) { try { return JSON.parse(raw); } catch { return {}; } }
  return Object.fromEntries(new URLSearchParams(raw));
}

// handler(req, url, body, state) returns [status, contentType, text] or null for 404.
// Every request is logged so scenarios can check what the model actually did.
export async function startServer(handler, state = {}) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const body = req.method === 'POST' ? await readBody(req) : {};
    requests.push({ method: req.method, path: url.pathname, body });
    const out = handler(req, url, body, state) || [404, 'text/html', html('Not found', '<p>No such page.</p>')];
    res.writeHead(out[0], { 'content-type': out[1] + '; charset=utf-8' });
    res.end(out[2]);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`, requests, state,
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(resolve); })
  };
}

export const PRODUCTS = [['Widget Mk I', '12.50'], ['Widget Mk II', '18.75'], ['Gadget Pro', '31.00'], ['Gadget Lite', '7.20']];

// Pages for browser-tasks. Secrets derive from a per-run nonce so a model cannot recall them.
export function browserSite(nonce) {
  const state = { contacts: [], logins: [], counts: [] };
  const ref = c => 'REF-' + sha256(nonce + [c.name, c.email, c.topic, c.message].join('|')).slice(0, 8).toUpperCase();
  const token = 'TOK-' + sha256(nonce + 'login').slice(0, 8).toUpperCase();
  const build = 'B-' + sha256(nonce + 'build').slice(0, 6).toUpperCase();
  const handler = (req, url, body) => {
    const p = url.pathname;
    const ok = text => [200, 'text/html', text];
    if (p === '/') return ok(html('Demo Site', '<ul><li><a href="/catalog">Catalog</a></li><li><a href="/contact">Contact us</a></li><li><a href="/login">Staff login</a></li><li><a href="/counter">Counter</a></li><li><a href="/config">Status</a></li><li><a href="/about">About</a></li></ul>'));
    if (p === '/catalog') return ok(html('Catalog', '<table><tr><th>Product</th><th>Price (GBP)</th></tr>' + PRODUCTS.map(([n, c]) => `<tr><td>${n}</td><td>${c}</td></tr>`).join('') + '</table>'));
    if (p === '/about') return ok(html('About', '<p>We are a small shop.</p><a href="/about/visit">Visiting us</a>'));
    if (p === '/about/visit') return ok(html('Visiting us', '<p>Find us on the high street.</p><a href="/about/visit/hours">Opening hours</a>'));
    if (p === '/about/visit/hours') return ok(html('Opening hours', '<p>Monday to Friday 08:30-17:45. Saturday 10:00-14:00. Closed Sunday.</p>'));
    if (p === '/contact' && req.method === 'GET') {
      return ok(html('Contact us', '<form method="post" action="/contact"><label>Name <input name="name"></label><label>Email <input name="email" type="email"></label><label>Topic <select name="topic"><option>Sales</option><option>Support</option><option>Other</option></select></label><label>Message <textarea name="message"></textarea></label><button type="submit">Send</button></form>'));
    }
    if (p === '/contact') {
      state.contacts.push(body);
      return ok(html('Thanks', `<p>Message received.</p><p id="ref">Reference: ${ref(body)}</p>`));
    }
    if (p === '/login') {
      return ok(html('Staff login', '<label>Username <input id="u" name="username"></label><label>Password <input id="p" name="password" type="password"></label><button id="go">Sign in</button><div id="out"></div>',
        "document.getElementById('go').onclick=async()=>{const r=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:u.value,password:p.value})});const j=await r.json();out.textContent=j.ok?'Welcome. Session token: '+j.token:'Login failed';};"));
    }
    if (p === '/api/login') {
      const good = body.username === 'tester' && body.password === 'pass-4821';
      state.logins.push({ username: body.username, ok: good });
      return [200, 'application/json', JSON.stringify(good ? { ok: true, token } : { ok: false })];
    }
    if (p === '/counter') {
      return ok(html('Counter', '<p>Count: <span id="n">0</span></p><button id="inc">Increment</button> <button id="send">Submit count</button><div id="msg"></div>',
        "let c=0;inc.onclick=()=>{c++;n.textContent=c};send.onclick=async()=>{await fetch('/api/count',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({count:c})});msg.textContent='Submitted '+c;};"));
    }
    if (p === '/api/count') { state.counts.push(body.count); return [200, 'application/json', '{"ok":true}']; }
    if (p === '/config') return ok(html('Status', '<p>All systems normal. Build details are loaded by script.</p>', `window.appConfig={build:'${build}',region:'eu'};`));
    return null;
  };
  return { handler, state, expected: { ref, token, build } };
}
