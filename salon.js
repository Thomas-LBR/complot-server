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
  return { myId: player.id, room: { code, hostId, phase, revision, preview:room.preview,
    players: room.players.map(p => ({ id:p.id, name:p.name, connected:present(p), skin:normalizeSkin(p.skin) })) } };
}
function attachSalon(io, graceMs) {
  return require('./secret-room').attachSecretGame(io, graceMs, {
    namespace:'/salon', createRoom, addPlayer, snapshot, advanceAbsent: () => false,
    command(room,player,event,data) {
      if(event!=='preview'||room.hostId!==player.id||typeof data.game!=='string'||
         data.game==='salon'||!Object.hasOwn(require('./group-switch').capacity,data.game)) {
        throw Error('Seul l’hôte peut sélectionner un jeu du catalogue.');
      }
      room.preview=data.game;
    },
  });
}
module.exports = { createRoom, addPlayer, attachSalon };
