const matchClock = require('./match-clock');
const {randomInt, randomUUID, randomBytes} = require('node:crypto');
const {normalizeSkin} = require('./skins');
const {present} = require('./room-disconnect');
const {attachSecretGame} = require('./secret-room');

const EXCUSE = 22;
const need = (condition, message) => { if (!condition) throw Error(message); };

function createRoom(code) {
  return {code, players:[], hostId:null, revision:0, phase:'waiting', stage:null,
    deadline:null, resolution:null, results:[], round:0, size:0, dealer:null, current:null, trick:[], lastTrick:null,
    winners:[], history:[], seq:0, interruption:null};
}
function addPlayer(room, name) {
  need(room.players.length < 4, 'Le Tarot africain accueille quatre joueurs maximum.');
  const player = {name, id:randomUUID(), token:randomBytes(24).toString('hex'),
    ready:false, connected:true, lives:14, bid:null, won:0, loss:0, hand:[], revealed:false};
  room.players.push(player);
  room.hostId ||= player.id;
  return player;
}
function log(room, text) {
  room.history.push(matchClock.record(room,{id:++room.seq, text}));
  if (room.history.length > 60) room.history.shift();
}
function next(room, id) {
  const seat = room.players.findIndex(p => p.id === id);
  return room.players[(seat + 1) % room.players.length].id;
}
function deal(room) {
  const deck = Array.from({length:22}, (_, i) => i+1);
  for (let i=deck.length-1; i>0; i--) {
    const j = randomInt(i+1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  room.size = 5 - room.round % 5;
  room.round++;
  room.dealer = room.dealer ? next(room, room.dealer) : room.players.at(-1).id;
  room.current = next(room, room.dealer);
  room.stage = 'bid';
  room.trick = [];
  room.lastTrick = null;
  for (const p of room.players) {
    Object.assign(p, {bid:null, won:0, loss:0, revealed:false,
      hand:deck.splice(0,room.size).sort((a,b) => a-b)});
  }
  log(room, 'Donne '+room.round+' · '+(room.size === 1 ? 'Carte sur le front' : room.size+' cartes'));
}
function forbiddenBid(room) {
  if (room.stage !== 'bid' || room.current !== room.dealer) return null;
  const remaining = room.size - room.players.reduce((n,p) => n + (p.bid ?? 0), 0);
  return remaining >= 0 ? remaining : null;
}
function score(room) {
  // Score once, as the last card lands. The table stays visible until the deadline.
  for (const p of room.players) {
    p.loss = Math.min(p.lives, Math.abs(p.bid - p.won));
    p.lives -= p.loss;
  }
  room.results.push({round:room.round, players:room.players.map(({id,name,bid,won,loss,lives})=>({id,name,bid,won,loss,lives}))});
  log(room, 'Donne '+room.round+' · '+room.players.map(p => p.name+' '+p.won+'/'+p.bid+' '+(p.loss?'−'+p.loss:'✓')+' ('+p.lives+' ♥)').join(' · '));
  if (room.players.some(p => p.lives === 0)) {
    const high = Math.max(...room.players.map(p => p.lives));
    room.winners = room.players.filter(p => p.lives === high).map(p => p.id);
  }
}
function play(room, player, card, value) {
  player.hand.splice(player.hand.indexOf(card),1);
  room.trick.push({id:player.id, card, value, playedAt:Date.now()});
  log(room, player.name+' joue '+(card === EXCUSE ? 'l’Excuse à '+value : card)+'.');
  if (room.trick.length < room.players.length) {
    room.current = next(room, player.id);
    return;
  }
  const best = room.trick.reduce((a,b) => a.value > b.value ? a : b);
  const winner = room.players.find(p => p.id === best.id);
  winner.won++;
  room.lastTrick = {winner:winner.id, cards:room.trick};
  const last = player.hand.length === 0;
  const startedAt = Date.now();
  room.current = null;
  room.stage = 'resolution';
  room.deadline = startedAt + (last ? 4200 : 2800);
  room.resolution = {winner:winner.id, last, startedAt, collectAt:room.deadline-540};
  log(room, winner.name+' remporte le pli avec '+best.value+'.');
  if (last) score(room);
}

// The shared deadline scheduler also checks this on commands and reconnects.
function expire(room, now=Date.now()) {
  if (room.phase !== 'playing' || room.stage !== 'resolution' ||
      !room.resolution || !room.deadline || now < room.deadline) return false;
  const {winner,last}=room.resolution;
  room.resolution=null;
  room.deadline=null;
  room.trick=[];
  room.revision++;
  if (!last) {
    room.current=winner;
    room.stage='play';
    log(room,'Nouveau pli · '+room.players.find(p=>p.id===winner).name+' commence.');
  } else if (room.winners.length) {
    room.phase='finished';
    room.stage='scores';
    const names=room.players.filter(p=>room.winners.includes(p.id)).map(p=>p.name);
    log(room,'Victoire · '+names.join(' et '));
  } else deal(room);
  return true;
}
function command(room, player, event, data={}) {
  if (event === 'ready') {
    need(room.phase === 'waiting', 'La partie a déjà commencé.');
    player.ready = !player.ready;
    return;
  }
  if (['start','rematch'].includes(event)) {
    need(room.hostId === player.id, 'Action réservée à l’hôte.');
    if (event === 'rematch') {
      need(room.phase === 'finished', 'Partie en cours.');
      const {players,hostId,revision} = room;
      Object.assign(room, createRoom(room.code), {players,hostId,revision});
      for (const p of players) Object.assign(p, {ready:false, lives:14, bid:null, won:0, loss:0, hand:[], revealed:false});
      return;
    }
    need(room.phase === 'waiting' && room.players.length >= 2 && room.players.length <= 4 &&
        room.players.every(p => p.ready && present(p)), 'Il faut 2 à 4 joueurs prêts et connectés.');
    room.phase = 'playing';
    matchClock.begin(room);
    return deal(room);
  }

  need(room.stage !== 'resolution', 'Le pli est en cours de ramassage.');
  need(room.phase === 'playing' && room.current === player.id, 'Ce n’est pas ton tour.');
  if (event === 'bid') {
    need(room.stage === 'bid' && Number.isInteger(data.bid) && data.bid >= 0 && data.bid <= room.size, 'Annonce invalide.');
    need(data.bid !== forbiddenBid(room), 'Le total des annonces ne peut pas égaler le nombre de plis.');
    player.bid = data.bid;
    log(room, player.name+' annonce '+player.bid+'.');
    if (player.id === room.dealer) room.stage = 'play';
    room.current = next(room, player.id);
    return;
  }
  need(room.stage === 'play', 'Les annonces ne sont pas terminées.');
  // A blind play never accepts a guessed card ID. Only the Excuse needs a second action.
  if (room.size === 1 && !player.revealed) {
    need(event === 'reveal', 'Retourne ta carte avant de jouer.');
    if (player.hand[0] === EXCUSE) {
      player.revealed = true;
      return;
    }
    return play(room, player, player.hand[0], player.hand[0]);
  }
  need(event === 'play' && player.hand.includes(data.card), 'Choisis une carte de ta main.');
  if (data.card === EXCUSE) need(data.value === 0 || data.value === 22, 'L’Excuse vaut 0 ou 22.');
  else need(data.value === undefined, 'Seule l’Excuse change de valeur.');
  play(room, player, data.card, data.value ?? data.card);
}
function finish(room, winner, reason) {
  room.phase = 'finished';
  room.stage = null;
  room.current = null;
  room.deadline=null;
  room.resolution=null;
  room.winners=[];
  room.interruption = reason || 'Partie interrompue.';
  log(room, room.interruption);
}
function advanceAbsent(room, away) {
  const p = room.players.find(player => player.id === room.current);
  if (!p || room.phase !== 'playing' || !away(p)) return false;
  if (room.stage === 'bid') command(room,p,'bid',{bid:forbiddenBid(room) === 0 ? 1 : 0});
  else if (room.size === 1 && !p.revealed) command(room,p,'reveal');
  else {
    const card = p.hand[0];
    command(room,p,'play',{card, value:card === EXCUSE ? (p.won < p.bid ? 22 : 0) : undefined});
  }
  room.revision++;
  return true;
}
function snapshot(room, player) {
  const {code,hostId,revision,phase,stage,round,size,dealer,current,trick,lastTrick,winners,history,interruption} = room;
  const blind = size === 1 && phase === 'playing' && stage !== 'resolution';
  return {myId:player.id, hand:blind && !player.revealed ? [] : [...player.hand],
    room:{clock:matchClock.clock(room),resolution:room.resolution,deadline:room.deadline,results:room.results,code,hostId,revision,phase,stage,round,size,dealer,current,trick,lastTrick,winners,history,interruption,
      forbidden:forbiddenBid(room),
      players:room.players.map(p => ({
        id:p.id, name:p.name, skin:normalizeSkin(p.skin), ready:p.ready, connected:present(p),
        lives:p.lives, bid:p.bid, won:p.won, loss:p.loss, count:p.hand.length,
        front:blind && p.id !== player.id ? p.hand[0] ?? null : null,
      }))}};
}
function attachTarot(io, graceMs) {
  return attachSecretGame(io, graceMs, {
    namespace:'/tarot', maxPlayers:4, createRoom, addPlayer, command, snapshot, advanceAbsent, finish, expire,
  });
}
module.exports = {createRoom, addPlayer, command, snapshot, advanceAbsent, attachTarot, expire};
