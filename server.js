const http = require('http');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const PORT = process.env.PORT || 8080;
const DB_PATH = path.join(__dirname, 'recall.db');
const DIST = path.join(__dirname, 'dist', 'public');

let db;

async function init() {
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    db = new SQL.Database(fs.readFileSync(DB_PATH));
  } else {
    db = new SQL.Database();
  }
  db.run(`CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, location TEXT NOT NULL, venue TEXT,
    date TEXT NOT NULL, topics TEXT NOT NULL DEFAULT '[]',
    notes TEXT, appearance TEXT, contact_info TEXT,
    tags TEXT NOT NULL DEFAULT '[]'
  )`);
  persist();
}

function persist() {
  fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
}

function all(sql, params) {
  try {
    const stmt = db.prepare(sql);
    if (params) stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  } catch(e) { return []; }
}

function get(sql, params) {
  return all(sql, params)[0] || null;
}

function insert(sql, params) {
  db.run(sql, params);
  const r = db.exec('SELECT last_insert_rowid()');
  persist();
  return r[0].values[0][0];
}

function run(sql, params) {
  db.run(sql, params);
  persist();
}

function serveFile(res, filePath, mime) {
  try {
    res.writeHead(200, {'Content-Type': mime});
    res.end(fs.readFileSync(filePath));
  } catch { res.writeHead(404); res.end('Not found'); }
}

function json(res, status, data) {
  res.writeHead(status, {'Content-Type': 'application/json'});
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise(resolve => {
    let b = '';
    req.on('data', c => b += c);
    req.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve({}); } });
  });
}

async function start() {
  await init();
  http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const p = url.pathname, m = req.method;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (m === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    if (p === '/api/contacts' && m === 'GET')
      return json(res, 200, all('SELECT * FROM contacts ORDER BY date DESC'));

    if (p === '/api/contacts/search' && m === 'GET') {
      const q = `%${url.searchParams.get('q')||''}%`;
      return json(res, 200, all(
        'SELECT * FROM contacts WHERE name LIKE ? OR location LIKE ? OR venue LIKE ? OR notes LIKE ? OR tags LIKE ? OR topics LIKE ? ORDER BY date DESC',
        [q,q,q,q,q,q]
      ));
    }

    if (p === '/api/contacts' && m === 'POST') {
      const b = await readBody(req);
      if (!b.name || !b.location || !b.date) return json(res, 400, {error:'Missing fields'});
      const id = insert(
        'INSERT INTO contacts (name,location,venue,date,topics,notes,appearance,contact_info,tags) VALUES (?,?,?,?,?,?,?,?,?)',
        [b.name, b.location, b.venue||null, b.date, b.topics||'[]', b.notes||null, b.appearance||null, b.contactInfo||null, b.tags||'[]']
      );
      return json(res, 201, get('SELECT * FROM contacts WHERE id=?', [id]));
    }

    const m2 = p.match(/^\/api\/contacts\/(\d+)$/);
    if (m2) {
      const id = parseInt(m2[1]);
      if (m === 'GET') {
        const c = get('SELECT * FROM contacts WHERE id=?', [id]);
        return c ? json(res, 200, c) : json(res, 404, {error:'Not found'});
      }
      if (m === 'PATCH') {
        const b = await readBody(req);
        const c = get('SELECT * FROM contacts WHERE id=?', [id]);
        if (!c) return json(res, 404, {error:'Not found'});
        const u = {...c, ...b};
        run('UPDATE contacts SET name=?,location=?,venue=?,date=?,topics=?,notes=?,appearance=?,contact_info=?,tags=? WHERE id=?',
          [u.name, u.location, u.venue||null, u.date, u.topics||'[]', u.notes||null, u.appearance||null, u.contactInfo||u.contact_info||null, u.tags||'[]', id]);
        return json(res, 200, get('SELECT * FROM contacts WHERE id=?', [id]));
      }
      if (m === 'DELETE') {
        run('DELETE FROM contacts WHERE id=?', [id]);
        res.writeHead(204); res.end(); return;
      }
    }

    if (p.startsWith('/assets/')) {
      const mime = p.endsWith('.css') ? 'text/css' : 'application/javascript';
      return serveFile(res, path.join(DIST, p), mime);
    }

    serveFile(res, path.join(DIST, 'index.html'), 'text/html');
  }).listen(PORT, '0.0.0.0', () => {
    console.log(`✓ Recall is running — open http://localhost:${PORT} in your browser`);
  });
}

start().catch(e => { console.error(e); process.exit(1); });
