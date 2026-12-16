const { randomBytes } = require('node:crypto');
const { normalizeSkin } = require('./skins');

const capacity = {
  president: 8, skyjo: 8, complot: 8, bang: 7, timebomb: 6, chateau: 5, codenames: 12, undercover: 20, shot: 20,
};

function attachGroupSwitch(io, games) {
  function destinationFor(player) {
    const destination = player.groupMember?.destination;
    if (!destination || !games[destination.game].sessions.has(destination.token)) return null;
    return destination;
  }

  for (const [game, source] of Object.entries(games)) {
    const namespace = io.of(game === 'complot' ? '/' : '/' + game);
    const authKey = game === 'complot' ? 'sessionToken' : 'token';

    namespace.use((socket, next) => {
      const session = source.sessions.get(socket.handshake.auth?.[authKey]);
      const room = session && source.rooms.get(session.code);
      const player = room?.players.find(p => p.id === session.id);
      if (player?.moved) {
        socket.data.roomMove = destinationFor(player);
        delete socket.handshake.auth[authKey];
      }
      next();
    });

    namespace.on('connection', socket => {
      if (socket.data.roomMove) socket.emit('roomMoved', socket.data.roomMove);
      else if (socket.data.roomMove === null) {
        socket.emit(game === 'complot' ? 'sessionExpired' : 'expired');
      }

      socket.on('switchGame', (request, reply) => {
        if (typeof reply !== 'function') return;
        const room = typeof request?.code === 'string' && source.rooms.get(request.code);
        const player = room?.players?.find(p => p.socketId === socket.id && p.connected);
        if (!player || player.id !== (room.hostId ?? room.host) || !(room.phase === 'waiting' || room.phase === 'finished')) {
          return reply({ error: 'Seul l’hôte peut changer de jeu depuis le salon ou après la partie.' });
        }

        const nextGame = request.game;
        if (typeof nextGame !== 'string' || nextGame === game || !Object.hasOwn(games, nextGame)) {
          return reply({ error: 'Choisis un autre jeu.' });
        }
        if (room.players.length > capacity[nextGame]) {
          return reply({ error: 'Ce jeu ne peut pas accueillir tout le groupe.' });
        }
        const target = games[nextGame];
        if (target.rooms.size >= 300) return reply({ error: 'Le serveur de ce jeu est complet.' });

        let code;
        do {
          code = randomBytes(3).toString('hex').slice(0, 5).toUpperCase();
        } while (target.rooms.has(code));
        const nextRoom = target.createRoom(code);
        // Add the host first so the game's normal lobby setup assigns the correct host.
        const members = [player, ...room.players.filter(p => p !== player)];
        const moves = members.map(previous => {
          const next = target.addPlayer(nextRoom, previous.name ?? previous.username);
          next.skin = normalizeSkin(previous.skin);
          next.ready = false;
          next.connected = false;
          next.groupMember = previous.groupMember ?? {};
          return { previous, next, destination: { game: nextGame, code, token: next.token } };
        });

        // Close the old lobby to new joins while existing sessions can still follow the group.
        room.phase = 'finished';
        target.rooms.set(code, nextRoom);
        for (const { next } of moves) target.sessions.set(next.token, { code, id: next.id });
        for (const { previous, next, destination } of moves) {
          const socketId = previous.socketId;
          previous.groupMember = next.groupMember;
          next.groupMember.destination = destination;
          previous.moved = true;
          previous.connected = false;
          previous.socketId = null;
          if (socketId) namespace.to(socketId).emit('roomMoved', destination);
        }
        reply({ ok: true });
      });
    });
  }
}

module.exports = { attachGroupSwitch };
