// STRIKE OPS - servidor multiplayer (Wi-Fi / rede local ou internet)
// Serve o index.html e gerencia salas por WebSocket.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { WebSocketServer } = require('ws');
const PORTA = process.env.PORT || 3000, MAX_JOGADORES = 8;

const server = http.createServer((req, res) => {
  fs.readFile(path.join(__dirname, 'index.html'), (err, data) => {
    if (err) { res.writeHead(500); return res.end('index.html não encontrado'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const salas = {};            // nome -> { jogadores:Set, host:ws, mapa:string }
let proxId = 1;

const info = p => ({ id: p.id, nome: p.nome, cor: p.cor });
const enviar = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const todos = (s, m) => salas[s] && salas[s].jogadores.forEach(p => enviar(p, m));
const outros = (ws, m) => salas[ws.sala] && salas[ws.sala].jogadores.forEach(p => p !== ws && enviar(p, m));
const placar = s => [...salas[s].jogadores].map(p => ({ id: p.id, nome: p.nome, k: p.k, d: p.d, ping: p.ping || 0 }));
const dadosPlacar = s => ({ t: 'placar', placar: placar(s), host: salas[s].host.id, total: salas[s].jogadores.size });

function entrar(ws, nome, m) {
  ws.sala = nome; ws.nome = String(m.nome || 'Jogador').slice(0, 14);
  ws.cor = /^#[0-9a-f]{6}$/i.test(m.cor) ? m.cor : '#0284c7'; ws.k = 0; ws.d = 0; ws.ping = 0;
  const s = salas[nome]; s.jogadores.add(ws);
  enviar(ws, { t: 'welcome', id: ws.id, sala: nome, mapa: s.mapa, host: s.host.id, jogadores: [...s.jogadores].filter(p => p !== ws).map(info) });
  outros(ws, { t: 'join', p: info(ws) });
  todos(nome, dadosPlacar(nome));
}

wss.on('connection', ws => {
  ws.id = proxId++;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }

    if (m.t === 'create' || m.t === 'join') {
      if (ws.sala) return;
      const nome = String(m.sala || '').trim().toUpperCase().slice(0, 16);
      if (!nome) return enviar(ws, { t: 'erro', msg: 'Digite o nome da sala.' });
      if (m.t === 'create') {
        if (salas[nome]) return enviar(ws, { t: 'erro', msg: 'Já existe uma sala com esse nome. Escolha outro nome ou entre nela.' });
        salas[nome] = { jogadores: new Set(), host: ws, mapa: ['dust', 'mirage', 'nuke'].includes(m.mapa) ? m.mapa : 'dust' };
      } else {
        if (!salas[nome]) return enviar(ws, { t: 'erro', msg: 'Sala não encontrada. Confira o nome com quem criou.' });
        if (salas[nome].jogadores.size >= MAX_JOGADORES) return enviar(ws, { t: 'erro', msg: 'Sala cheia (máx. ' + MAX_JOGADORES + ').' });
      }
      return entrar(ws, nome, m);
    }

    if (m.t === 'ping') { ws.ping = Math.min(999, +m.p || 0); return enviar(ws, { t: 'pong', ts: m.ts }); }
    if (!ws.sala || !salas[ws.sala]) return;

    if (m.t === 'state') outros(ws, { t: 'state', id: ws.id, s: m.s });
    else if (m.t === 'shot') outros(ws, { t: 'shot', id: ws.id, a: m.a, b: m.b, w: m.w });
    else if (m.t === 'hit') {
      const alvo = [...salas[ws.sala].jogadores].find(p => p.id === m.id);
      if (alvo) enviar(alvo, { t: 'hit', por: ws.id, dano: m.dano, hs: m.hs, arma: m.arma });
    } else if (m.t === 'died') {
      const k = [...salas[ws.sala].jogadores].find(p => p.id === m.por);
      ws.d++; if (k && k !== ws) k.k++;
      todos(ws.sala, { t: 'kill', killer: m.por, victim: ws.id, arma: m.arma, hs: m.hs, placar: placar(ws.sala) });
    }
  });

  ws.on('close', () => {
    const s = salas[ws.sala]; if (!s) return;
    s.jogadores.delete(ws); outros(ws, { t: 'leave', id: ws.id });
    if (!s.jogadores.size) return void delete salas[ws.sala];
    if (s.host === ws) s.host = [...s.jogadores][0];      // passa o comando da sala
    todos(ws.sala, dadosPlacar(ws.sala));
  });
});

// Atualiza placar e pings de todo mundo a cada 2 segundos
setInterval(() => Object.keys(salas).forEach(s => todos(s, dadosPlacar(s))), 2000);

server.listen(PORTA, '0.0.0.0', () => {
  console.log('\n STRIKE OPS rodando!\n');
  Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal)
    .forEach(i => console.log(`  Abra no PC/celular da mesma rede Wi-Fi:  http://${i.address}:${PORTA}`));
  console.log(`  Neste computador:  http://localhost:${PORTA}\n`);
});
