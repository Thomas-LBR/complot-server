const { randomBytes } = require('node:crypto');
const { normalizeSkin } = require('./skins');

const capacity = {
  salon: 20, belote: 4, french: 5, poker: 10, signal: 8, tarot: 4, president: 8, skyjo: 8, complot: 8, bang: 7, timebomb: 6, chateau: 5, codenames: 12, undercover: 20, shot: 20,
};

function attachGroupSwitch(io, games) {
  io.roomCodeTaken = code => Object.values(games).some(game => game.rooms.has(code));
  // A shared invite can also arrive while the host is configuring a game.
  io.joinSelectedGame = (socket, data, name) => {
    const code = String(data.code || '').trim().toUpperCase();
    if (games.salon.rooms.has(code)) return false;
    const game = Object.keys(games).find(id => games[id].rooms.has(code));
    if (!game) return false;
    const target = games[game];
    const room = target.rooms.get(code);
    if (room.phase !== 'waiting') throw Error('Partie en cours. Attends le retour au salon.');
    if (room.players.length >= capacity[game]) throw Error('Le jeu est complet.');
    if (room.players.some(p => (p.name ?? p.username).toLowerCase() === name.toLowerCase())) throw Error('Ce pseudo est déjà pris.');
    if (socket.data.joinedGame) throw Error('Connexion déjà en cours.');
    const player = target.addPlayer(room, name);
    player.connected = false;
    player.skin = normalizeSkin(data.skin);
    target.sessions.set(player.token, {code, id:player.id});
    if (typeof room.revision === 'number') room.revision++;
    socket.data.joinedGame = true;
    socket.emit('roomMoved', {game, code, token:player.token});
    return true;
  };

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
      if (session?.moved || player?.moved) {
        socket.data.roomMove = destinationFor(session.moved ? session : player);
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
        if (!player || player.id !== (room.hostId ?? room.host)) {
          return reply({ error: 'Seul l’hôte peut arrêter la partie ou changer de jeu.' });
        }
        const nextGame = request.game;
        // Ending a live match is an explicit return to the shared lobby only.
        if (request.endMatch === true) {
          if (game === 'salon' || nextGame !== 'salon' || !['playing', 'drafting'].includes(room.phase)) {
            return reply({ error: 'Impossible d’arrêter cette partie. Vérifie la table.' });
          }
        } else if (room.phase !== 'waiting' && room.phase !== 'finished') {
          return reply({ error: 'Seul l’hôte peut changer de jeu depuis le salon ou après la partie.' });
        }

        if (typeof nextGame !== 'string' || nextGame === game || !Object.hasOwn(games, nextGame)) {
          return reply({ error: 'Choisis un autre jeu.' });
        }
        if (room.players.length > capacity[nextGame]) {
          return reply({ error: 'Ce jeu ne peut pas accueillir tout le groupe.' });
        }
        const target = games[nextGame];
        if (target.rooms.size >= 300) return reply({ error: 'Le serveur de ce jeu est complet.' });

        const persistent = game === 'salon' || nextGame === 'salon' || room.persistent;
        let code = room.code;
        if (!persistent) {
          do { code = randomBytes(3).toString('hex').slice(0, 5).toUpperCase(); }
          while (io.roomCodeTaken(code));
        }
        if (target.rooms.has(code)) return reply({error:'Ce code est déjà utilisé.'});
        const nextRoom = target.createRoom(code);
        nextRoom.persistent = persistent;
        // Keep only completed public results when the group changes games.
        const presidentArchive = game === 'president'
          ? { history:room.roundHistory, series:room.series }
          : room.presidentArchive;
        if (persistent && presidentArchive) {
          if (nextGame === 'president') {
            nextRoom.roundHistory = presidentArchive.history;
            nextRoom.series = presidentArchive.series+1;
          } else nextRoom.presidentArchive = presidentArchive;
        }
        // Add the host first so the game's normal lobby setup assigns the correct host.
        // Complot and BANG! retain abandoned seats. Only temporary absences keep a session.
        const others = room.players.filter(p => p !== player && source.sessions.has(p.token));
        if (room.players.some(p=>p.lobbySeat!=null)) others.sort((a,b)=>a.lobbySeat-b.lobbySeat);
        const members = [player, ...others];
        const moves = members.map(previous => {
          const next = target.addPlayer(nextRoom, previous.name ?? previous.username);
          next.skin = normalizeSkin(previous.skin);
          next.ready = false;
          next.connected = false;
          next.groupMember = previous.groupMember ?? {};
          return { previous, next, destination: { game: nextGame, code, token: next.token } };
        });

        // Close the old lobby to new joins while existing sessions can still follow the group.
        source.cancelDeadline?.(room);
        room.phase = 'finished';
        if (persistent) source.rooms.delete(room.code);
        target.rooms.set(code, nextRoom);
        for (const { next } of moves) target.sessions.set(next.token, { code, id: next.id });
        for (const { previous, next, destination } of moves) {
          const socketId = previous.socketId;
          previous.groupMember = next.groupMember;
          next.groupMember.destination = destination;
          if (persistent) {
            // Keep a single forwarding token per player and namespace for sleeping devices.
            const member = next.groupMember;
            member.aliases ||= new Map();
            const old = member.aliases.get(game);
            if (old && socketId) source.sessions.delete(old);
            member.aliases.set(game, previous.token);
            source.sessions.set(previous.token, {moved:true, groupMember:member});
            const token = previous.token;
            const expiry = setTimeout(() => source.sessions.delete(token), 3600000);
            expiry.unref();
          }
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

module.exports = { attachGroupSwitch, capacity };
