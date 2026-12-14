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
