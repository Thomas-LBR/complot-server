const { randomInt, randomUUID, randomBytes } = require('node:crypto');
const { normalizeSkin } = require('./skins');
const { present } = require('./room-disconnect');

const need = (condition, message) => { if (!condition) throw Error(message); };
const byRank = (a, b) => a.rank - b.rank || a.suit - b.suit;
const ranks = ['3','4','5','6','7','8','9','10','V','D','R','A','2'];

function createRoom(code) {
  return { code, hostId:null, phase:'waiting', revision:0, round:0, players:[], order:[],
    dealer:null, current:null, pile:null, passed:[], skipped:[], restriction:null, action:null, history:[], seq:0 };
}
function addPlayer(room, name) {
  const player = { id:randomUUID(), token:randomBytes(24).toString('hex'), name, hand:[], ready:false, connected:true };
  room.players.push(player);
  room.hostId ||= player.id;
  return player;
}
function log(room, text) {
  room.history = [...room.history, { id:++room.seq, text }].slice(-30);
}
function report(room, kind, player, text, cards = []) {
  log(room, text);
  room.action = { id:room.seq, kind, playerId:player?.id ?? null, text, cards };
}
function clearRestriction(room) {
  room.restriction = null;
  room.skipped = [];
}
function nextSeat(room, from, predicate) {
  const index = room.players.findIndex(p => p.id === from);
  for (let distance = 1; distance <= room.players.length; distance++) {
    const player = room.players[(index + distance) % room.players.length];
    if (predicate(player)) return player.id;
  }
  return null;
}
function exchange(higher, lower, count) {
  const weak = higher.hand.splice(0, count);
  const strong = lower.hand.splice(-count);
  higher.hand.push(...strong);
  lower.hand.push(...weak);
  higher.hand.sort(byRank);
  lower.hand.sort(byRank);
}
function deal(room) {
  const deck = Array.from({length:52}, (_, id) => ({ id, rank:id % 13, suit:Math.floor(id / 13) }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const perPlayer = Math.floor(deck.length / room.players.length);
  room.players.forEach(p => { p.hand = deck.splice(0, perPlayer).sort(byRank); });
  const previous = room.order.map(id => room.players.find(p => p.id === id));
  const sameTable = previous.length === room.players.length && previous.every(Boolean);
  room.dealer = sameTable ? previous.at(-1).id : room.hostId;
  room.order = [];
  room.passed = [];
  clearRestriction(room);
  room.pile = null;
  room.history = [];
  room.current = nextSeat(room, room.dealer, () => true);
  room.phase = 'playing';
  room.cut = null;
  room.round++;
  report(room, 'deal', null, 'Distribution des cartes.');
  if (sameTable) {
    exchange(previous[0], previous.at(-1), 2);
    exchange(previous[1], previous.at(-2), 1);
    log(room, 'Les échanges de cartes entre les rôles sont faits.');
  }
}
function finishIfLast(room) {
  const remaining = room.players.filter(p => p.hand.length);
  if (remaining.length === 1) {
    room.order.push(remaining[0].id);
    room.phase = 'finished';
    room.current = null;
    clearRestriction(room);
    return true;
  }
  return false;
}
function advance(room, player) {
  if (finishIfLast(room)) return;
  const canFollow = p => p.hand.length && p.id !== room.pile.playerId &&
    !room.passed.includes(p.id) && !room.skipped.includes(p.id);
  if (!room.players.some(canFollow)) {
    const last = room.pile.playerId;
    room.current = room.players.find(p => p.id === last && p.hand.length)?.id || nextSeat(room, last, p => p.hand.length);
    room.pile = null;
    room.passed = [];
    clearRestriction(room);
    log(room, 'La table est libre. Une nouvelle série commence.');
  } else {
    room.current = nextSeat(room, player.id, canFollow);
  }
}
function closePile(room, player, kind, cards) {
  const text = player.name + ' a coupé le jeu !';
  report(room, kind, player, text, cards);
  room.cut = { id:room.seq, kind, text, cards };
  room.pile = null;
  room.passed = [];
  clearRestriction(room);
  if (!finishIfLast(room)) {
    room.current = player.hand.length ? player.id : nextSeat(room, player.id, p => p.hand.length);
  }
}
function command(room, player, event, data = {}) {
  if (event === 'ready') {
    need(room.phase === 'waiting', 'La partie a commencé.');
    player.ready = !player.ready;
    return;
  }
  if (event === 'rematch') {
    need(room.phase === 'finished' && room.hostId === player.id, 'Seul l’hôte peut relancer.');
    room.phase = 'waiting';
    room.players.forEach(p => { p.hand = []; p.ready = false; });
    return;
  }
  if (event === 'start') {
    need(room.phase === 'waiting' && room.hostId === player.id, 'Seul l’hôte peut lancer.');
    need(room.players.length >= 4 && room.players.length <= 8 && room.players.every(p => present(p) && p.ready),
      'Il faut 4 à 8 joueurs prêts et connectés.');
    deal(room);
    return;
  }
  need(room.phase === 'playing' && (room.current === player.id || event === 'cut'), 'Ce n’est pas ton tour.');
  if (event === 'pass') {
    need(room.pile, 'Ouvre la série avec une carte ou un groupe.');
    if (room.restriction?.playerId === player.id) {
      room.restriction = null;
      room.skipped.push(player.id);
      report(room, 'skip', player, player.name + ' saute son tour.');
    } else {
      room.passed.push(player.id);
      report(room, 'pass', player, player.name + ' passe.');
    }
    advance(room, player);
    return;
  }

  const ids = data.cards;
  need((event === 'play' || event === 'cut') && Array.isArray(ids) && ids.length >= 1 && ids.length <= 4 && new Set(ids).size === ids.length,
    'Choisis de une à quatre cartes.');
  const cards = ids.map(id => player.hand.find(c => c.id === id));
  const rank = cards[0]?.rank;
  need(cards.every(c => c && c.rank === rank), 'Choisis des cartes de même valeur dans ta main.');
  const previous = room.pile;
  const same = previous && rank === previous.cards[0].rank;
  const run = same ? [...(previous.run || previous.cards), ...cards] : cards;
  const square = run.length === 4;
  const completesSquare = same && square && previous.cards.length !== 3;
  if (event === 'cut') {
    need(previous?.cards.length !== 3, 'Un brelan ne peut pas être coupé par une seule carte.');
    need(completesSquare, 'La coupe doit compléter exactement quatre cartes.');
  } else {
    if (room.restriction?.playerId === player.id) {
      need(rank === room.restriction.rank, ranks[room.restriction.rank] + ' ou rien !');
    }
    need(completesSquare || !previous || (cards.length === previous.cards.length && rank >= previous.cards[0].rank),
      'Il faut le même nombre de cartes et une valeur égale ou supérieure.');
  }
  player.hand = player.hand.filter(c => !ids.includes(c.id));
  room.pile = { playerId:player.id, cards, run };
  room.passed = [];
  clearRestriction(room);
  if (!player.hand.length) room.order.push(player.id);
  if (square || rank === ranks.length - 1) {
    closePile(room, player, square ? 'square' : 'two', run);
    return;
  }
  report(room, same ? 'restriction' : 'play', player, player.name + ' pose ' + cards.length + ' × ' + ranks[rank] + '.', cards);
  advance(room, player);
  if (same && room.phase === 'playing' && room.pile) {
    room.restriction = { playerId:room.current, rank, count:cards.length };
  }
}
function finish(room, winner, reason) {
  room.phase = 'finished';
  room.current = null;
  room.order = [];
  clearRestriction(room);
  log(room, reason || 'Manche interrompue.');
}
function advanceAbsent(room, away) {
  const player = room.players.find(p => p.id === room.current);
  if (room.phase !== 'playing' || !player || !away(player)) return false;
  if (room.pile) command(room, player, 'pass');
  else command(room, player, 'play', { cards:[player.hand[0].id] });
  room.revision++;
  return true;
}
function snapshot(room, player) {
  const { code, hostId, phase, revision, round, order, current, pile, history } = room;
  return { myId:player.id, hand:player.hand, room:{ code, hostId, phase, revision, round, order, current, pile, history,
    cut:room.cut, passed:room.passed, skipped:room.skipped, restriction:room.restriction, action:room.action,
    players:room.players.map(p => ({id:p.id,name:p.name,skin:normalizeSkin(p.skin),
      ready:p.ready,connected:present(p),count:p.hand.length})) } };
}
function attachPresident(io, graceMs) {
  return require('./secret-room').attachSecretGame(io, graceMs, {
    namespace:'/president',maxPlayers:8,createRoom,addPlayer,finish,advanceAbsent,snapshot,command,
  });
}
module.exports = { createRoom, addPlayer, command, snapshot, advanceAbsent, attachPresident };
