const test = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { createGameServer } = require('./server');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(condition) {
  for (let i = 0; i < 180; i++) {
    if (condition()) return;
    await delay(15);
  }
  throw Error('État attendu non reçu');
}

for (const name of ['complot', 'bang', 'timebomb', 'chateau', 'codenames', 'undercover']) {
  test(`${name}: a quick reconnect preserves the seat; an absent player no longer blocks the table`, async () => {
    const game = createGameServer({ reconnectGraceMs: 700 });
    await new Promise(resolve => game.server.listen(0, '127.0.0.1', resolve));
    const classic = name === 'complot';
    const url = `http://127.0.0.1:${game.server.address().port}${classic ? '' : '/' + name}`;
    const clients = [];

    function connect(token) {
      const socket = io(url, { transports: ['websocket'], auth: classic ? { sessionToken: token } : { token } });
      const client = { socket };
      clients.push(client);
      socket.on(classic ? 'gameState' : 'state', state => { client.state = state; });
      socket.on('session', session => { client.token = classic ? session.token : session; });
      socket.on(classic ? 'sessionExpired' : 'expired', () => { client.expired = true; });
      socket.on('errorMessage', message => { client.error = message; });
      return client;
    }

    async function send(client, event, data = {}) {
      await delay(90);
      const before = client.state;
      client.error = null;
      client.socket.emit(classic ? event : 'command', classic ? data : { event, data, revision: client.state?.room.revision });
      await until(() => client.state !== before || client.error);
      assert.equal(client.error, null);
    }

    try {
      for (let i = 0; i < 4; i++) {
        const client = connect();
        await until(() => client.socket.connected);
        const code = clients[0].state?.room.code;
        await send(client, classic ? (i ? 'joinRoom' : 'createRoom') : (i ? 'join' : 'create'), { name: `J${i}`, username: `J${i}`, code, roomCode: code });
      }
      const [host, observer, guest, fourth] = clients;
      for (const client of [host, observer, guest, fourth]) {
        if (!client.state.room.players.find(player => player.id === client.state.myId).ready) await send(client, classic ? 'setReady' : 'ready');
      }
      await send(host, classic ? 'startGame' : 'start');
      assert.equal(host.state.room.phase, 'playing');
      const code=host.state.room.code;
      const room=(classic?game.rooms:game[name].rooms).get(code);
      const player=room.players.find(p=>p.id===host.state.myId);
      const index=room.players.indexOf(player);
      const nextState=()=>({complot:room.current,bang:room.activeId,timebomb:room.activeId,chateau:room.current,codenames:room.team,undercover:room.queue?.[0]}[name]);
      if (name==='complot'||name==='chateau') room.current=index;
      if (name==='bang'||name==='timebomb') {room.activeId=player.id;room.pending=null;}
      if (name==='codenames') room.team=player.team;
      if (name==='undercover') room.queue=[player.id,...room.queue.filter(id=>id!==player.id)];
      const before=nextState();
      host.socket.emit('presence',true);
      await until(()=>observer.state.room.players.some(p=>p.id===player.id&&!p.connected));
      host.socket.emit('presence',false);
      await until(()=>observer.state.room.players.some(p=>p.id===player.id&&p.connected));
      assert.equal(nextState(),before);
      host.socket.emit('presence',true);
      await until(()=>observer.state.room.players.some(p=>p.id===player.id&&!p.connected));
      assert.equal(observer.state.room.paused,false);
      await until(()=>nextState()!==before);
      assert.equal(room.phase,'playing');
      assert.equal(room.players.length,4);
      assert.notEqual(player.alive,false);
      host.socket.emit('presence',false);
      await until(()=>observer.state.room.players.some(p=>p.id===player.id&&p.connected));
      host.socket.disconnect();
      await until(()=>!player.connected);
      await delay(800);
      const resumed=connect(host.token);
      await until(()=>resumed.state);
      assert.equal(resumed.state.myId,player.id);
      assert.equal(resumed.state.room.code,code);
      assert.equal(resumed.state.room.players.length,4);
    } finally {
      clients.forEach(client => client.socket.disconnect());
      await game.close();
    }
  });
}
