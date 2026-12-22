const matchClock = require('./match-clock');
const { randomInt, randomUUID, randomBytes } = require('node:crypto');
const { normalizeSkin } = require('./skins');
const { present } = require('./room-disconnect');

const need = (condition, message) => { if (!condition) throw Error(message); };
const byRank = (a, b) => a.rank - b.rank || a.suit - b.suit;
const ranks = ['3','4','5','6','7','8','9','10','V','D','R','A','2'];

function createRoom(code) {
  return { code, hostId:null, phase:'waiting', stage:'play', revision:0, round:0, series:1, players:[], order:[],
    previousOrder:[], roundHistory:[], exchange:null,
    dealer:null, current:null, pile:null, passed:[], skipped:[], penalized:[], restriction:null, action:null, history:[], seq:0 };
}
function addPlayer(room, name) {
  const player = { id:randomUUID(), token:randomBytes(24).toString('hex'), name, hand:[], wins:0, ready:false, connected:true };
  room.players.push(player);
  room.hostId ||= player.id;
  return player;
}
function log(room, text) {
  room.history = [...room.history, matchClock.record(room,{ id:++room.seq, text })].slice(-150);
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
function titleAt(index, size) {
  if (index < 0) return null;
  if (index === 0) return 'Président';
  if (index === size - 1) return 'Trou du cul';
  if (size >= 4 && index === 1) return 'Vice-président';
  if (size >= 4 && index === size - 2) return 'Vice-trou du cul';
  return 'Neutre';
}
function prepareExchange(room, order) {
  const pair = (highIndex, lowIndex, count) => {
    const high = room.players.find(p => p.id === order[highIndex]);
    const low = room.players.find(p => p.id === order[lowIndex]);
    return {
      highId:high.id, lowId:low.id, count,
      automaticIds:low.hand.slice(-count).map(card => card.id),
      selectedIds:null,
    };
  };
  const last = order.length - 1;
  const pairs = [pair(0,last,2)];
  if (order.length >= 4) pairs.push(pair(1,last-1,1));
  // The Socket.IO command increments the revision after preparing the exchange.
  room.exchange = { id:room.seq, startRevision:room.revision+1, pairs };
  room.stage = 'exchange';
  room.current = null;
  log(room, 'Choisissez les cartes à échanger pour la manche '+room.round+'.');
}
function confirmExchange(room, player, data) {
  need(room.phase === 'playing' && room.stage === 'exchange' && room.exchange && data.exchangeId === room.exchange.id,
    'Cet échange n’est plus disponible.');
  const pair = room.exchange.pairs.find(item => item.highId === player.id);
  need(pair && !pair.selectedIds, 'Tu ne peux plus modifier cet échange.');
  const ids = data.cards;
  need(Array.isArray(ids) && ids.length === pair.count && new Set(ids).size === pair.count,
    'Sélectionne exactement '+pair.count+' carte(s).');
  need(ids.every(id => player.hand.some(card => card.id === id)), 'Une carte sélectionnée n’est pas dans ta main initiale.');
  pair.selectedIds = [...ids];
  if (room.exchange.pairs.every(item => item.selectedIds)) {
    const publicPairs = room.exchange.pairs.map(({highId,lowId,count})=>({highId,lowId,count}));
    const transfers = room.exchange.pairs.map(item => {
      const high = room.players.find(p => p.id === item.highId);
      const low = room.players.find(p => p.id === item.lowId);
      const chosen = high.hand.filter(card => item.selectedIds.includes(card.id));
      const best = low.hand.filter(card => item.automaticIds.includes(card.id));
      need(chosen.length === item.count && best.length === item.count, 'Échange invalide.');
      return { high,low,chosen,best };
    });
    // Both pairs are confirmed against their initial hands before any transfer.
    for (const {high,low,chosen,best} of transfers) {
      high.hand = [...high.hand.filter(c => !chosen.includes(c)), ...best].sort(byRank);
      low.hand = [...low.hand.filter(c => !best.includes(c)), ...chosen].sort(byRank);
      high.exchangeResult = { partnerId:low.id, sent:chosen, received:best };
      low.exchangeResult = { partnerId:high.id, sent:best, received:chosen };
    }
    room.exchange = null;
    room.stage = 'play';
    room.current = room.previousOrder.at(-1);
    report(room, 'exchange', null, 'Échanges terminés. Le Trou du cul commence.');
    room.action.pairs = publicPairs;
  }
}
function acceptExchangeRevision(room, event, data, revision) {
  return event === 'confirmExchange' && room.stage === 'exchange' && !!room.exchange &&
    room.exchange.id === data.exchangeId && Number.isInteger(revision) &&
    revision >= room.exchange.startRevision && revision <= room.revision;
}
function canContinue(room) {
  return room.order.length === room.players.length &&
    new Set(room.order).size === room.players.length &&
    room.players.every(p => room.order.includes(p.id));
}
function resetSeries(room) {
  if (room.round > 0) room.series++;
  room.round = 0;
  room.order = [];
  room.previousOrder = [];
  room.penalized = [];
  room.exchange = null;
  room.stage = 'play';
  room.players.forEach(p => { p.wins=0; p.exchangeResult=null; });
}
function deal(room, previousOrder = []) {
  const deck = Array.from({length:52}, (_, id) => ({ id, rank:id % 13, suit:Math.floor(id / 13) }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const perPlayer = Math.floor(deck.length / room.players.length);
  room.players.forEach(p => { p.hand = deck.splice(0, perPlayer).sort(byRank); p.exchangeResult=null; });
  room.previousOrder = previousOrder;
  room.dealer = previousOrder.at(-1) || room.hostId;
  room.order = [];
  room.penalized = [];
  room.passed = [];
  clearRestriction(room);
  room.pile = null;
  if (!previousOrder.length) room.history = [];
  room.current = nextSeat(room, room.dealer, () => true);
  room.phase = 'playing';
  room.stage = 'play';
  room.exchange = null;
  room.cut = null;
  room.round++;
  if (!previousOrder.length) matchClock.begin(room);
  report(room, 'deal', null, 'Distribution des cartes.');
  if (previousOrder.length) prepareExchange(room,previousOrder);
}
function finishIfLast(room) {
  const remaining = room.players.filter(p => p.hand.length);
  if (remaining.length === 1) {
    room.order.push(remaining[0].id);
    // The first player to finish on a 2 receives the last rank. Later
    // penalties fill the remaining lowest positions.
    room.order.push(...room.penalized.slice().reverse());
    const winner = room.players.find(p => p.id === room.order[0]);
    if (winner) winner.wins++;
    room.roundHistory.push({
      series:room.series, round:room.round,
      ranking:room.order.map((id,index) => ({
        name:room.players.find(p => p.id === id).name,
        title:titleAt(index,room.players.length), penalized:room.penalized.includes(id),
      })),
    });
    room.phase = 'finished';
    log(room, winner ? winner.name+' remporte la manche !' : 'Fin de la manche.');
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
  const penalized = room.penalized.includes(player.id);
  const text = penalized
    ? player.name + ' a terminé avec un 2 : pénalité de classement.'
    : kind === 'finish' ? player.name + ' a vidé sa main ! Nouveau pli.' : player.name + ' a coupé le jeu !';
  report(room, kind, player, text, cards);
  room.cut = kind === 'finish' ? null : { id:room.seq, kind, text, cards };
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
    resetSeries(room);
    room.phase = 'waiting';
    room.players.forEach(p => { p.hand = []; p.ready = false; });
    return;
  }
  if (event === 'start') {
    need(room.phase === 'waiting' && room.hostId === player.id, 'Seul l’hôte peut lancer.');
    need(room.players.length >= 2 && room.players.length <= 8 && room.players.every(p => present(p) && p.ready),
      'Il faut 2 à 8 joueurs prêts et connectés.');
    deal(room);
    return;
  }
  if (event === 'nextRound' || event === 'newGame') {
    need(room.phase === 'finished' && room.hostId === player.id, 'Seul l’hôte peut lancer après la manche.');
    need(room.players.length >= 2 && room.players.length <= 8, 'Il faut 2 à 8 joueurs.');
    if (event === 'nextRound') {
      need(canContinue(room), 'Le groupe a changé. Lance une nouvelle partie.');
      deal(room,[...room.order]);
    } else {
      resetSeries(room);
      deal(room);
    }
    return;
  }
  if (event === 'confirmExchange') {
    confirmExchange(room,player,data);
    return;
  }
  need(room.stage !== 'exchange', 'Attendez la fin des échanges.');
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
  if (!player.hand.length) {
    if (rank === ranks.length - 1) room.penalized.push(player.id);
    else room.order.push(player.id);
  }
  if (square || rank === ranks.length - 1) {
    closePile(room, player, square ? 'square' : 'two', run);
    return;
  }
  if (!player.hand.length) {
    closePile(room, player, 'finish', run);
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
  room.penalized = [];
  room.exchange = null;
  room.stage = 'play';
  clearRestriction(room);
  log(room, reason || 'Manche interrompue.');
}
function advanceAbsent(room, away) {
  if (room.phase === 'playing' && room.stage === 'exchange') {
    const pair = room.exchange.pairs.find(item => !item.selectedIds && away(room.players.find(p => p.id === item.highId)));
    if (!pair) return false;
    const player = room.players.find(p => p.id === pair.highId);
    log(room, player.name+' est absent : les cartes les plus faibles sont données automatiquement.');
    confirmExchange(room,player,{exchangeId:room.exchange.id,cards:player.hand.slice(0,pair.count).map(c=>c.id)});
    room.revision++;
    return true;
  }
  const player = room.players.find(p => p.id === room.current);
  if (room.phase !== 'playing' || !player || !away(player)) return false;
  if (room.pile) command(room, player, 'pass');
  else command(room, player, 'play', { cards:[player.hand[0].id] });
  room.revision++;
  return true;
}
function snapshot(room, player) {
  const { code, hostId, phase, revision, round, order, current, pile, history } = room;
  const titles = phase === 'finished' && order.length ? order : room.previousOrder;
  const pair = room.exchange?.pairs.find(item => item.highId === player.id || item.lowId === player.id);
  const exchangeView = pair ? {
    role:pair.highId === player.id ? 'choose' : 'automatic',
    count:pair.count, partnerId:pair.highId === player.id ? pair.lowId : pair.highId,
    cardIds:pair.highId === player.id ? pair.selectedIds || [] : pair.automaticIds,
    confirmed:!!pair.selectedIds,
  } : null;
  return { myId:player.id, hand:player.hand, exchangeView,
    exchangeResult:room.action?.kind==='exchange'?player.exchangeResult || null:null,
    room:{ code, hostId, phase, revision, round, order:order.filter(id=>room.players.some(p=>p.id===id)), current, pile, history, clock:matchClock.clock(room),
    stage:room.stage, series:room.series, roundHistory:room.roundHistory, canContinue:canContinue(room),
    exchange:room.exchange ? {id:room.exchange.id,pairs:room.exchange.pairs.map(({highId,lowId,count,selectedIds})=>({highId,lowId,count,confirmed:!!selectedIds}))} : null,
    cut:room.cut, passed:room.passed, skipped:room.skipped, penalized:room.penalized, restriction:room.restriction, action:room.action,
    players:room.players.map(p => ({id:p.id,name:p.name,skin:normalizeSkin(p.skin),
      ready:p.ready,connected:present(p),count:p.hand.length,wins:p.wins,title:titleAt(titles.indexOf(p.id),titles.length)})) } };
}
function attachPresident(io, graceMs) {
  return require('./secret-room').attachSecretGame(io, graceMs, {
    namespace:'/president',maxPlayers:8,createRoom,addPlayer,finish,advanceAbsent,snapshot,command,acceptRevision:acceptExchangeRevision,
  });
}
module.exports = { createRoom, addPlayer, command, snapshot, advanceAbsent, attachPresident };
