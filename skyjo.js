const matchClock = require('./match-clock');
const { randomUUID, randomBytes, randomInt } = require('node:crypto');
const { normalizeSkin } = require('./skins');
const need = (condition, message) => { if (!condition) throw Error(message); };
function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
function createRoom(code) {
  return { code, hostId:null, players:[], phase:'waiting', stage:'setup', round:0, revision:0,
    deck:[], discard:[], current:0, closer:null, previousCloser:null, held:null, source:null, history:[], seq:0 };
}
function addPlayer(room, name) {
  const player = { id:randomUUID(), token:randomBytes(24).toString('hex'), name, ready:false,
    connected:true, grid:[], scores:[], total:0 };
  room.players.push(player);
  room.hostId ||= player.id;
  return player;
}
function log(room, text) {
  room.history = [...room.history, matchClock.record(room,{ id:++room.seq, text })].slice(-60);
}
function beginRound(room) {
  room.deck = shuffle(Array.from({length:15}, (_, i) => i - 2)
    .flatMap(value => Array(value === -2 ? 5 : value === 0 ? 15 : 10).fill(value)));
  room.players.forEach(p => { p.grid = Array.from({length:12}, () => ({value:room.deck.pop(), open:false})); });
  room.discard = [room.deck.pop()];
  room.round++;
  room.stage = 'setup';
  room.phase = 'playing';
  room.closer = null;
  room.held = null;
  room.source = null;
  log(room, 'Manche ' + room.round + ' — retournez deux cartes.');
}
function clearColumns(room, player) {
  for (let column = 0; column < 4; column++) {
    const indices = [column, column + 4, column + 8];
    const cards = indices.map(i => player.grid[i]);
    if (cards.every(c => c?.open && c.value === cards[0].value)) {
      indices.forEach(i => { room.discard.push(player.grid[i].value); player.grid[i] = null; });
      log(room, player.name + ' efface une colonne de ' + cards[0].value + '.');
    }
  }
}
const sum = player => player.grid.reduce((total, c) => total + (c?.open ? c.value : 0), 0);
function scoreRound(room) {
  room.players.forEach(p => {
    p.grid.forEach(c => { if (c) c.open = true; });
    clearColumns(room, p);
  });
  const closer = room.players.find(p => p.id === room.closer);
  const doubled = closer && sum(closer) > 0 && room.players.some(p => p !== closer && sum(p) <= sum(closer));
  room.players.forEach(p => {
    const score = sum(p) * (p === closer && doubled ? 2 : 1);
    p.scores.push(score);
    p.total += score;
  });
  if (doubled) log(room, closer.name + ' double ses points de manche.');
  room.previousCloser = room.closer;
  room.stage = 'scores';
  if (room.players.some(p => p.total >= 100)) room.phase = 'finished';
  log(room, 'Manche terminée. Les scores sont comptabilisés.');
}
function endTurn(room) {
  const player = room.players[room.current];
  clearColumns(room, player);
  if (!room.closer && player.grid.every(c => !c || c.open)) {
    room.closer = player.id;
    log(room, player.name + ' termine — un dernier tour pour les autres.');
  }
  room.held = null;
  room.source = null;
  room.stage = 'draw';
  room.current = (room.current + 1) % room.players.length;
  if (room.players[room.current].id === room.closer) scoreRound(room);
}
function finish(room, winner, reason) {
  room.phase = 'finished';
  room.stage = 'interrupted';
  room.held = null;
  log(room, reason || 'Partie interrompue.');
}
function command(room, player, event, data = {}) {
  if (event === 'ready') {
    need(room.phase === 'waiting', 'La partie a commencé.');
    player.ready = !player.ready;
    return;
  }
  if (event === 'rematch') {
    need(room.hostId === player.id && room.phase === 'finished', 'Action réservée à l’hôte après la partie.');
    room.phase = 'waiting';
    room.players.forEach(p => { p.ready = false; });
    return;
  }
  if (event === 'start') {
    need(room.hostId === player.id && room.phase === 'waiting', 'Seul l’hôte lance la partie.');
    need(room.players.length >= 2 && room.players.length <= 8 && room.players.every(p => p.ready && p.connected), 'Il faut 2 à 8 joueurs prêts et connectés.');
    room.players.forEach(p => { p.scores = []; p.total = 0; });
    room.round = 0; room.history=[]; matchClock.begin(room);
    room.previousCloser = null;
    beginRound(room);
    return;
  }
  need(room.phase === 'playing', 'Aucune manche en cours.');
  if (event === 'next') {
    need(room.hostId === player.id && room.stage === 'scores', 'Attendez la fin de la manche.');
    beginRound(room);
    return;
  }
  if (room.stage === 'setup') {
    need(event === 'reveal' && player.grid.filter(c => c?.open).length < 2, 'Retournez deux cartes.');
    const card = player.grid[data.index];
    need(Number.isInteger(data.index) && card && !card.open, 'Choisissez une carte cachée.');
    card.open = true;
    log(room, player.name+' révèle '+card.value+'.');
    if (room.players.every(p => p.grid.filter(c => c?.open).length === 2)) {
      room.current = room.previousCloser
        ? Math.max(0, room.players.findIndex(p => p.id === room.previousCloser))
        : room.players.reduce((best, p, i) => sum(p) > sum(room.players[best]) ? i : best, 0);
      room.stage = 'draw';
    }
    return;
  }
  need(room.players[room.current].id === player.id, 'Ce n’est pas votre tour.');
  if (event === 'draw') {
    need(room.stage === 'draw' && ['deck', 'discard'].includes(data.source), 'Choisissez une pile.');
    if (data.source === 'deck' && !room.deck.length) {
      const top = room.discard.pop();
      room.deck = shuffle(room.discard);
      room.discard = [top];
    }
    const pile = data.source === 'deck' ? room.deck : room.discard;
    need(pile.length, 'Pile vide.');
    room.held = pile.pop();
    room.source = data.source;
    room.stage = 'replace';
    log(room, player.name + (data.source === 'deck' ? ' pioche une carte.' : ' prend la défausse.'));
    return;
  }
  if (event === 'discard') {
    need(room.stage === 'replace' && room.source === 'deck', 'Cette carte doit être échangée.');
    room.discard.push(room.held);
    room.held = null;
    room.stage = 'reveal';
    return;
  }
  const card = player.grid[data.index];
  need(Number.isInteger(data.index) && card, 'Choisissez une carte de votre tableau.');
  if (event === 'replace') {
    need(room.stage === 'replace', 'Piochez d’abord.');
    room.discard.push(card.value);
    player.grid[data.index] = {value:room.held, open:true};
    log(room, player.name + ' remplace une carte par ' + room.held + '.');
  } else {
    need(event === 'reveal' && room.stage === 'reveal' && !card.open, 'Retournez une carte cachée.');
    card.open = true;
    log(room, player.name + ' révèle ' + card.value + '.');
  }
  endTurn(room);
}
function advanceAbsent(room, away) {
  if (room.phase !== 'playing') return false;
  if (room.stage === 'setup') {
    const player = room.players.find(p => away(p) && p.grid.filter(c => c?.open).length < 2);
    if (!player) return false;
    command(room, player, 'reveal', {index:player.grid.findIndex(c => c && !c.open)});
  } else {
    const player = room.players[room.current];
    if (room.stage === 'scores' || !away(player)) return false;
    if (room.held !== null) room.discard.push(room.held);
    const card = player.grid.find(c => c && !c.open);
    if (card) card.open = true;
    log(room, player.name + ' est absent — une carte est révélée automatiquement.');
    endTurn(room);
  }
  room.revision++;
  return true;
}
function snapshot(room, player) {
  return {myId:player.id, held:room.players[room.current]?.id === player.id ? room.held : null,
    room:{code:room.code,hostId:room.hostId,phase:room.phase,stage:room.stage,revision:room.revision,
      round:room.round,activeId:room.players[room.current]?.id,closer:room.closer,source:room.source,
      deckCount:room.deck.length,discard:room.discard.at(-1) ?? null,clock:matchClock.clock(room),history:room.history,
      players:room.players.map(p => ({id:p.id,name:p.name,skin:normalizeSkin(p.skin),connected:p.connected && p.awaySince == null,
        ready:p.ready,total:p.total,scores:p.scores,visibleTotal:sum(p),
        grid:p.grid.map(c => c ? {open:c.open,value:c.open ? c.value : null} : null)}))}};
}
function attachSkyjo(io, graceMs) {
  return require('./secret-room').attachSecretGame(io, graceMs, {
    namespace:'/skyjo',maxPlayers:8,createRoom,addPlayer,finish,advanceAbsent,snapshot,command,
  });
}
module.exports = {createRoom,addPlayer,command,snapshot,attachSkyjo,scoreRound,advanceAbsent};
