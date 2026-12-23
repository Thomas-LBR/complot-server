const { once } = require('node:events');
const test = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { createGameServer } = require('./server');
const { normalizeSkin } = require('./skins');

test('the host can move the group from a lobby or finished game, including offline players', { timeout: 10000 }, async t => {
  const app = createGameServer();
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  const clients = [];
  t.after(async () => {
    clients.forEach(socket => socket.disconnect());
    await app.close();
  });

  function client(game, token) {
    const root = game === 'complot';
    const socket = io(origin + (root ? '' : '/' + game), {
      autoConnect: false, forceNew: true, reconnection: false, transports: ['websocket'],
      auth: root ? { sessionToken: token } : { token },
    });
    clients.push(socket);
    return socket;
  }

  const host = client('complot');
  const guest = client('complot');
  const absent = client('complot');
  const skin = normalizeSkin({ avatar: 'ghost', color: 'pink' });
  const connected = clients.map(socket => once(socket, 'connect'));
  clients.forEach(socket => socket.connect());
  await Promise.all(connected);

  const created = once(host, 'gameState');
  host.emit('createRoom', { username: 'Camille', skin });
  const [{ room: { code } }] = await created;
  const joined = once(guest, 'gameState');
  guest.emit('joinRoom', { roomCode: code, username: 'Morgan' });
  await joined;
  const absentSession = once(absent, 'session');
  absent.emit('joinRoom', { roomCode: code, username: 'Sam' });
  const [{ token: oldToken }] = await absentSession;
  const source = app.rooms.get(code);
  absent.disconnect();

  const switchTo = (socket, code, game) => socket.timeout(1500).emitWithAck('switchGame', { code, game });
  source.phase = 'playing';
  assert.match((await switchTo(host, code, 'shot')).error, /après la partie/);
  source.phase = 'waiting';
  assert.match((await switchTo(guest, code, 'shot')).error, /Seul l’hôte/);
  assert.ok((await switchTo(host, code, 'constructor')).error);
  assert.equal(app.shot.rooms.size, 0);

  const hostMove = once(host, 'roomMoved');
  const guestMove = once(guest, 'roomMoved');
  assert.deepEqual(await switchTo(host, code, 'shot'), { ok: true });
  const [[first], [second]] = await Promise.all([hostMove, guestMove]);
  assert.equal(first.game, 'shot');
  assert.equal(first.code, second.code);
  assert.notEqual(first.token, second.token);
  assert.ok((await switchTo(host, code, 'shot')).error);
  assert.equal(app.shot.rooms.size, 1);
  const lateGuest = client('complot');
  const lateConnection = once(lateGuest, 'connect');
  lateGuest.connect();
  await lateConnection;
  const closedLobby = once(lateGuest, 'errorMessage');
  lateGuest.emit('joinRoom', { roomCode: code, username: 'Charlie' });
  assert.match((await closedLobby)[0], /déjà commencé/);

  const newHost = client('shot', first.token);
  const newGuest = client('shot', second.token);
  const hostState = once(newHost, 'state');
  const guestState = once(newGuest, 'state');
  newHost.connect();
  newGuest.connect();
  const [[firstState], [secondState]] = await Promise.all([hostState, guestState]);
  assert.equal(firstState.room.phase, 'waiting');
  assert.equal(firstState.room.hostId, firstState.myId);
  assert.deepEqual(firstState.room.players.map(p => p.name), ['Camille', 'Morgan', 'Sam']);
  assert.deepEqual(firstState.room.players[0].skin, skin);
  assert.equal(secondState.room.players.find(p => p.name === 'Sam').connected, false);
  assert.ok(secondState.room.players.every(p => !p.token));

  // An absent member follows even if the group has since moved to a third room.
  app.shot.rooms.get(first.code).phase = 'finished';
  const nextMove = once(newHost, 'roomMoved');
  assert.deepEqual(await switchTo(newHost, first.code, 'complot'), { ok: true });
  const [next] = await nextMove;
  const returning = client('complot', oldToken);
  const redirected = once(returning, 'roomMoved');
  returning.connect();
  const [third] = await redirected;
  assert.equal(third.game, 'complot');
  assert.equal(third.code, next.code);
  assert.notEqual(third.token, next.token);
  const recovered = client('complot', third.token);
  const recoveredState = once(recovered, 'gameState');
  recovered.connect();
  const [playerState] = await recoveredState;
  assert.equal(playerState.room.players.find(p => p.id === playerState.myId).username, 'Sam');
});

const tables = ['belote','french','poker','signal','tarot','president','skyjo','complot','bang','timebomb','chateau','codenames','undercover','shot'];
for (const game of [...tables,'duel']) {
  test(game+' · seul l’hôte peut interrompre et ramener le groupe au salon', {timeout:8000}, async t => {
    const id = game === 'duel' ? 'complot' : game;
    const app = createGameServer(), clients = [];
    app.server.listen(0, '127.0.0.1');
    await once(app.server,'listening');
    t.after(async () => { clients.forEach(s => s.disconnect()); await app.close(); });
    const origin = 'http://127.0.0.1:'+app.server.address().port;
    async function open(ns,token,expected=ns==='complot'?'gameState':'state') {
      const s = io(origin+(ns==='complot'?'':'/'+ns), {
        forceNew:true, transports:['websocket'], autoConnect:false,
        auth:ns==='complot'?{sessionToken:token}:{token},
      });
      clients.push(s);
      const reply = once(s,expected);
      s.connect();
      const [state] = await reply;
      return {s,state};
    }
    const {createRoom,addPlayer} = require('./salon');
    const code = 'ABC12', lobby = createRoom(code);
    app.salon.rooms.set(code,lobby);
    for (let i=0;i<(game==='duel'?2:4);i++) {
      const p=addPlayer(lobby,'J'+i);
      p.skin=normalizeSkin({avatar:'ghost',color:'pink'});
      app.salon.sessions.set(p.token,{code,id:p.id});
    }
    const move = (s,game,endMatch=false) => s.timeout(1500).emitWithAck('switchGame',{game,code,endMatch});
    const group = await Promise.all(lobby.players.map(p=>open('salon',p.token)));
    const transfers = group.map(({s})=>once(s,'roomMoved'));
    assert.ok((await move(group[0].s,id)).ok);
    const tickets = await Promise.all(transfers);
    const seats = await Promise.all(tickets.map(([m])=>open(id,m.token)));
    const [{s:host},{s:guest}] = seats;
    const rooms = id==='complot'?app.rooms:app[id].rooms;
    const room=rooms.get(code);
    assert.ok((await move(host,'salon',true)).error);
    room.players.forEach(p=>{p.ready=true;});
    const started=once(host,id==='complot'?'gameState':'state');
    if (id==='complot') host.emit('startGame');
    else host.emit('command',{event:'start',revision:room.revision});
    await started;
    assert.equal(room.phase,game==='duel'?'drafting':'playing');
    assert.match((await move(guest,'salon',true)).error,/Seul l’hôte/);
    assert.ok((await move(host,'salon')).error);
    assert.ok((await move(host,'skyjo',true)).error);
    assert.ok(!app.salon.rooms.has(code));
    const victim = game==='bang' && room.players[3].role==='Shérif' ? 2 : 3;
    const away = victim===3 ? 2 : 3;
    const removed = game==='complot'||game==='bang';
    if (removed) {
      await new Promise(resolve=>setTimeout(resolve,100));
      const left = once(seats[victim].s,id==='complot'?'leftRoom':'left');
      const data={id:room.players[victim].id};
      if (id==='complot') host.emit('removeDisconnected',data);
      else host.emit('command',{event:'remove',data,revision:room.revision});
      await left;
    }
    if (seats.length>2) {
      const offline=once(host,id==='complot'?'gameState':'state');
      seats[away].s.disconnect();
      await offline;
    }
    const returns=[once(host,'roomMoved'),once(guest,'roomMoved')];
    assert.ok((await move(host,'salon',true)).ok);
    assert.ok((await move(host,'salon',true)).error);
    assert.equal(rooms.has(code),false);
    const [[first],[second]]=await Promise.all(returns);
    assert.equal(first.game,'salon');
    assert.equal(second.code,code);
    assert.notEqual(first.token,second.token);
    const {state}=await open('salon',first.token);
    assert.equal(state.room.hostId,state.myId);
    assert.equal(state.room.phase,'waiting');
    assert.deepEqual(state.room.players.map(p=>p.name),lobby.players.filter((_,i)=>!removed||i!==victim).map(p=>p.name));
    assert.deepEqual(state.room.players[0].skin,lobby.players[0].skin);
    if (seats.length>2) {
      const redirect=await open(id,tickets[away][0].token,'roomMoved');
      assert.equal(redirect.state.game,'salon');
      const back=await open('salon',redirect.state.token);
      assert.equal(back.state.room.players.find(p=>p.id===back.state.myId).name,'J'+away);
    }
  });
}
