const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const W = 1200, H = 800, R = 18, WIN = 10;
const WALLS = [[260,180,140,40],[800,180,140,40],[260,580,140,40],[800,580,140,40],[580,330,40,140],[120,370,100,40],[980,370,100,40]];
const rooms = new Map();
let nextId = 1;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
});
const wss = new WebSocketServer({ server, maxPayload: 512 });

const hitsWall = (x, y, r) => WALLS.some(([a,b,w,h]) =>
  Math.hypot(x - Math.max(a, Math.min(x, a+w)), y - Math.max(b, Math.min(y, b+h))) < r);

function spawn(p) {
  do { p.x = 40 + Math.random()*(W-80); p.y = 40 + Math.random()*(H-80); } while (hitsWall(p.x, p.y, R+5));
  p.hp = 3; p.safe = Date.now() + 1500;
}

wss.on('connection', ws => {
  let room, p;
  ws.on('message', data => {
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!m) return;
    if (m.t === 'join' && !p) {
      const code = String(m.room || 'snow').slice(0, 20);
      room = rooms.get(code) || { players: new Map(), balls: [], msg: '', until: 0 };
      if (room.players.size >= 12) return ws.close(4000);
      rooms.set(code, room);
      p = { id: nextId++, ws, name: String(m.name || 'Player').slice(0, 12), score: 0, dx: 0, dy: 0, cool: 0 };
      spawn(p); room.players.set(p.id, p);
      ws.send(JSON.stringify({ t: 'hello', id: p.id, W, H, walls: WALLS }));
    } else if (p && m.t === 'move') {
      const x = Number(m.x) || 0, y = Number(m.y) || 0, l = Math.max(1, Math.hypot(x, y));
      p.dx = x / l; p.dy = y / l;
    } else if (p && m.t === 'throw' && Date.now() > p.cool && Date.now() > room.until) {
      const a = Number(m.a);
      if (!Number.isFinite(a)) return;
      p.cool = Date.now() + 450; p.safe = 0;
      room.balls.push({ x: p.x, y: p.y, vx: Math.cos(a)*18, vy: Math.sin(a)*18, o: p.id, life: 32 });
    }
  });
  ws.on('close', () => {
    if (!p) return;
    room.players.delete(p.id);
    if (!room.players.size) for (const [k, v] of rooms) if (v === room) rooms.delete(k);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const ps = [...room.players.values()];
    for (const p of ps) {
      const x = Math.max(R, Math.min(W-R, p.x + p.dx*7)), y = Math.max(R, Math.min(H-R, p.y + p.dy*7));
      if (!hitsWall(x, p.y, R)) p.x = x;
      if (!hitsWall(p.x, y, R)) p.y = y;
    }
    room.balls = room.balls.filter(b => {
      b.x += b.vx; b.y += b.vy;
      if (--b.life < 0 || b.x < 0 || b.y < 0 || b.x > W || b.y > H || hitsWall(b.x, b.y, 6)) return false;
      const t = ps.find(p => p.id !== b.o && Math.hypot(p.x-b.x, p.y-b.y) < R+7);
      if (!t) return true;
      if (now < t.safe) return false;
      if (--t.hp <= 0) {
        const s = room.players.get(b.o);
        if (s && ++s.score >= WIN) {
          room.msg = s.name + ' wins the snow battle!'; room.until = now + 5000;
          ps.forEach(q => { q.score = 0; spawn(q); });
          room.balls = [];
        } else spawn(t);
      }
      return false;
    });
    if (now < room.until) room.balls = [];
    const state = JSON.stringify({ t: 'state', msg: now < room.until ? room.msg : '',
      p: ps.map(p => [p.id, p.name, Math.round(p.x), Math.round(p.y), p.hp, p.score, now < p.safe ? 1 : 0]),
      b: room.balls.map(b => [Math.round(b.x), Math.round(b.y)]) });
    ps.forEach(p => p.ws.readyState === 1 && p.ws.send(state));
  }
}, 33);

server.listen(process.env.PORT || 3000, () => console.log('Snow Battle running on port ' + (process.env.PORT || 3000)));
