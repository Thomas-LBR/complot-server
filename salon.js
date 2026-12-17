const { randomUUID, randomBytes } = require('node:crypto');
const { present } = require('./room-disconnect');
const { normalizeSkin } = require('./skins');

function createRoom(code) {
  return { code, players: [], hostId: null, phase: 'waiting', revision: 0 };
}
function addPlayer(room, name) {
  const player = { id: randomUUID(), token: randomBytes(24).toString('hex'), name, connected: true };
  room.players.push(player);
  room.hostId ||= player.id;
  return player;
}
function snapshot(room, player) {
  const { code, hostId, revision, phase } = room;
  return { myId: player.id, room: { code, hostId, phase, revision,
    players: room.players.map(p => ({ id:p.id, name:p.name, connected:present(p), skin:normalizeSkin(p.skin) })) } };
}
function attachSalon(io, graceMs) {
  return require('./secret-room').attachSecretGame(io, graceMs, {
    namespace:'/salon', createRoom, addPlayer, snapshot, advanceAbsent: () => false,
    command() { throw Error('Sélectionnez un jeu dans le catalogue.'); },
  });
}
module.exports = { createRoom, addPlayer, attachSalon };
