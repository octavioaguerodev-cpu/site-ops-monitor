// Dobles de prueba del lab: la UAPI de cPanel (LangPHP) y el endpoint de comentarios de ClickUp.
// El "PHP" elegido se escribe en /state/php-version; un mu-plugin del lab en wp-b lo lee y devuelve 500 con ea-php99.
import http from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const STATE = '/state/php-version';
const AUTH = 'cpanel lab:labtoken';
const VHOST = 'wp-b';
const comments = [];

if (!existsSync(STATE)) writeFileSync(STATE, 'ea-php81');

const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
};
const uapi = (data, errors = null) => ({ status: errors ? 0 : 1, data, errors, messages: null, metadata: {} });

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fakes');
    if (url.pathname.startsWith('/execute/')) {
      if (req.headers.authorization !== AUTH) return json(res, 401, uapi(null, ['Access denied']));
      if (url.pathname === '/execute/LangPHP/php_get_vhost_versions') {
        return json(res, 200, uapi([{ vhost: VHOST, version: readFileSync(STATE, 'utf8').trim(), account: 'lab' }]));
      }
      if (url.pathname === '/execute/LangPHP/php_set_vhost_versions') {
        if (url.searchParams.get('vhost') !== VHOST) return json(res, 200, uapi(null, ['vhost desconocido']));
        writeFileSync(STATE, url.searchParams.get('version'));
        return json(res, 200, uapi(null));
      }
    }
    const m = url.pathname.match(/^\/clickup\/task\/([^/]+)\/comment$/);
    if (req.method === 'POST' && m) {
      let body = '';
      for await (const c of req) body += c;
      comments.push({ task: m[1], authorization: req.headers.authorization, body: JSON.parse(body) });
      return json(res, 200, { id: String(comments.length) });
    }
    if (url.pathname === '/_clickup') return json(res, 200, comments);
    json(res, 404, { error: 'not_found' });
  })
  .listen(9000, () => console.log('fakes en :9000'));
