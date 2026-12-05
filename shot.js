const { randomInt, randomUUID, randomBytes } = require('node:crypto');
const { present } = require('./room-disconnect');
const { attachSecretGame } = require('./secret-room');

const questions = [
  'Qui ici avais-tu le moins envie de voir ce soir ?',
  'À qui ne confierais-tu jamais ton téléphone déverrouillé ?',
  'Qui serait capable de préparer un discours pour son propre anniversaire ?',
  'Qui prétendrait avoir compris les règles après avoir écouté trois secondes ?',
  'Qui donnerait les pires conseils amoureux avec le plus de conviction ?',
  'Qui réussirait à se disputer avec la voix de son GPS ?',
  'Qui lit les messages du groupe sans jamais répondre ?',
  'Qui repartirait avec le dernier morceau de pizza après avoir dit « servez-vous » ?',
  'Avec qui accepterais-tu de partir demain sans connaître la destination ?',
  'Qui serait le premier à chercher son prénom dans un livre de remerciements ?',
  'Qui pourrait te faire rire en plein silence avec un seul regard ?',
  'À qui ferais-tu le moins confiance pour organiser un rendez-vous à l’aveugle ?',
  'Qui mettrait « entrepreneur » dans sa bio après une vente sur Vinted ?',
  'Qui aurait déjà répété une dispute imaginaire sous la douche ?',
  'Qui serait le plus vexé de ne pas être désigné à cette question ?',
  'Qui ferait semblant de connaître un groupe avant de demander comment il s’écrit ?',
  'Qui serait prêt à trahir une alliance pour une place côté hublot ?',
  'À qui confierais-tu un secret que personne d’autre ne doit connaître ?',
  'Qui transformerait un petit retard en récit de survie ?',
  'Qui mettrait le plus de temps à remarquer que son micro est coupé ?',
  'Qui pourrait te convaincre d’acheter un objet dont tu ignorais l’existence ?',
  'Qui demanderait une dégustation de six parfums pour finir par prendre vanille ?',
  'Qui aurait le plus de mal à passer une soirée sans parler de soi ?',
  'Qui serait ton premier choix pour improviser un alibi complètement absurde ?',
];
function need(ok, message) { if (!ok) throw Error(message); }
function createRoom(code) {
  return {code, players:[], hostId:null, phase:'waiting', revision:0, round:0, deck:[], reader:null, target:null, votes:{}};
}
function addPlayer(room, name) {
  const player = {name, id:randomUUID(), token:randomBytes(24).toString('hex'), connected:true, ready:false};
  room.players.push(player);
  room.hostId ||= player.id;
  return player;
}
function deal(room) {
  const available = room.players.filter(present);
  need(available.length >= 2, 'Deux joueurs présents sont nécessaires.');
  const readers = available.filter(p => p.id !== room.reader);
  room.reader = readers[randomInt(readers.length)].id;
  if (!room.deck.length) room.deck = [...questions];
  room.question = room.deck.splice(randomInt(room.deck.length), 1)[0];
  room.round++;
  room.stage = 'pick';
  room.phase = 'playing';
  room.target = null;
  room.votes = {};
}
function command(room, player, event, data) {
  const host = room.hostId === player.id;
  if (event === 'ready' && room.phase === 'waiting') { player.ready = !player.ready; return; }
  if (event === 'start' && host && room.phase === 'waiting') {
    need(room.players.length >= 3 && room.players.every(p => p.ready && present(p)), 'Il faut trois joueurs prêts.');
    return deal(room);
  }
  if (event === 'rematch' && room.phase === 'finished' && host) {
    room.phase='waiting'; room.players.forEach(p => {p.ready=false;}); return;
  }
  need(room.phase === 'playing', 'Aucune carte en jeu.');
  if (event === 'next' && (host || (player.id === room.reader && room.stage === 'pick'))) return deal(room);
  if (event === 'finish' && host) return finish(room);
  if (event === 'pick' && room.stage === 'pick' && player.id === room.reader) {
    need(room.players.some(p => present(p) && p.id === data.id && p !== player), 'Choisissez un autre joueur présent.');
    room.target=data.id; room.stage='choice'; return;
  }
  if (event === 'vote' && room.stage === 'choice') {
    need(player.id !== room.reader, 'Le lecteur ne participe pas à la révélation.');
    need(typeof data.drink === 'boolean' && !(player.id in room.votes), 'Votre choix est déjà enregistré.');
    room.votes[player.id]=data.drink;
    if (room.players.every(p => p.id === room.reader || room.votes[p.id] === true)) room.stage='public';
    return;
  }
  throw Error('Action indisponible.');
}
function finish(room) {room.phase='finished';room.stage=null;room.question=null;room.votes={};}
function advanceAbsent() {return false;} // The host can always skip a card.
function snapshot(r,p) {
  const mayRead = r.phase==='playing' && (p.id===r.reader || r.stage==='public' || (p.id===r.target && r.votes[p.id]===true));
  return {myId:p.id, question:mayRead?r.question:null, choice:r.votes[p.id]??null,
    room:{code:r.code,hostId:r.hostId,revision:r.revision,phase:r.phase,stage:r.stage,round:r.round,reader:r.reader,target:r.target,
      answers:Object.keys(r.votes).length,eligibleVoters:r.players.filter(q=>q.id!==r.reader).length,players:r.players.map(q=>({id:q.id,name:q.name,skin:q.skin,connected:present(q),ready:q.ready}))}};
}
function attachShot(io,graceMs) {
  return attachSecretGame(io,graceMs,{namespace:'/shot',createRoom,addPlayer,finish,advanceAbsent,snapshot,command});
}
module.exports={attachShot,createRoom,addPlayer,command,snapshot};
