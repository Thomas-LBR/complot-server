const matchClock = require('./match-clock');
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
  'Qui pourrait mentir alors que tout le monde connaît la vérité ?',
  'Qui pourrait inventer une excuse pour ne pas venir en soirée ?',
  'Qui pourrait se vexer pour absolument rien ?',
  'Qui pourrait raconter sa vie à un inconnu ?',
  'Qui pourrait oublier l’anniversaire de son partenaire ?',
  'Qui pourrait fouiller les réseaux sociaux de quelqu’un pendant trois heures ?',
  'Qui pourrait faire semblant de connaître quelqu’un ?',
  'Qui pourrait supprimer un message et faire comme si de rien n’était ?',
  'Qui pourrait être insupportable en vacances ?',
  'Qui pourrait avoir la pire hygiène de vie ?',
  'Qui pourrait être à l’origine de la séparation du groupe ?',
  'Qui pourrait parler mal de quelqu’un ici dans son dos ?',
  'Qui pourrait trahir un ami par amour ?',
  'Qui pourrait révéler un secret pendant une dispute ?',
  'Qui pourrait retourner une situation pour passer pour la victime ?',
  'Qui pourrait être hypocrite sans même s’en rendre compte ?',
  'Qui pourrait abandonner ses amis une fois en couple ?',
  'Qui pourrait raconter une version complètement différente d’une histoire ?',
  'Qui pourrait garder une rancune pendant dix ans ?',
  'Qui pourrait être jaloux de la réussite d’un ami ?',
  'Qui pourrait créer une embrouille uniquement par ennui ?',
  'Qui pourrait faire semblant d’apprécier quelqu’un dans cette pièce ?',
  'Qui pourrait être le plus manipulateur du groupe ?',
  'Qui pourrait ne jamais reconnaître ses torts ?',
  'Qui pourrait pardonner à quelqu’un uniquement par intérêt ?',
  'Qui pourrait retourner avec son ex en secret ?',
  'Qui pourrait avoir un crush sur quelqu’un dans cette pièce ?',
  'Qui pourrait draguer l’ex d’un ami ?',
  'Qui pourrait entretenir plusieurs relations en même temps ?',
  'Qui pourrait rester en couple par confort ?',
  'Qui pourrait tomber amoureux en une seule soirée ?',
  'Qui pourrait cacher une conversation à son partenaire ?',
  'Qui pourrait se mettre en couple uniquement pour rendre son ex jaloux ?',
  'Qui pourrait embrasser quelqu’un ici sans que personne ne le sache ?',
  'Qui pourrait pardonner une tromperie ?',
  'Qui pourrait être amoureux de deux personnes en même temps ?',
  'Qui pourrait avoir les pires red flags ?',
  'Qui pourrait regretter secrètement une ancienne relation ?',
  'Qui pourrait quitter son partenaire du jour au lendemain ?',
  'Qui pourrait avoir déjà menti sur ses sentiments ?',
  'Qui pourrait avoir la plus mauvaise réputation ?',
  'Qui pourrait être le moins fiable en cas de problème ?',
  'Qui pourrait changer complètement de personnalité selon les personnes présentes ?',
  'Qui pourrait avoir le plus de secrets inavouables ?',
  'Qui pourrait se croire beaucoup plus intelligent qu’il ne l’est ?',
  'Qui pourrait être le plus mauvais perdant ?',
  'Qui pourrait être le plus difficile à supporter en couple ?',
  'Qui pourrait être ami avec quelqu’un uniquement par intérêt ?',
  'Qui pourrait avoir le plus gros ego ?',
  'Qui pourrait donner des conseils qu’il ne suit jamais lui-même ?',
  'Qui pourrait être le plus susceptible de gâcher une soirée ?',
  'Qui pourrait être le plus jaloux du groupe ?',
  'Qui pourrait juger quelqu’un alors qu’il fait exactement la même chose ?',
  'Qui pourrait avoir le plus de choses à cacher sur son téléphone ?',
  'Qui pourrait être complètement différent de l’image qu’il renvoie ?',
  'À qui confieriez-vous le moins votre plus gros secret ?',
  'Qui serait le dernier que vous choisiriez comme colocataire ?',
  'À qui feriez-vous le moins confiance pour organiser votre mariage ?',
  'Qui serait le plus difficile à défendre pendant une dispute ?',
  'Qui aurait le plus de mal à entendre ce que les autres pensent réellement de lui ?',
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
function log(room,text) {
  room.history.push(matchClock.record(room,{id:++room.seq,text}));
  if(room.history.length>100) room.history.shift();
}
function deal(room) {
  const available = room.players.filter(present);
  need(available.length >= 2, 'Deux joueurs présents sont nécessaires.');
  const readers = available.filter(p => p.id !== room.reader);
  room.reader = readers[randomInt(readers.length)].id;
  if (!room.deck.length) room.deck = [...questions];
  room.question = room.deck.splice(randomInt(room.deck.length), 1)[0];
  if (room.phase === 'waiting') {
    room.history=[]; room.seq=0; room.round=0;
    matchClock.begin(room);
  }
  room.round++;
  room.stage = 'pick';
  room.phase = 'playing';
  log(room,'Tour '+room.round+' · '+available.find(p=>p.id===room.reader).name+' reçoit la question.');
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
    log(room,player.name+' désigne '+room.players.find(p=>p.id===data.id).name+'.'); room.target=data.id; room.stage='choice'; return;
  }
  if (event === 'vote' && room.stage === 'choice') {
    need(player.id !== room.reader, 'Le lecteur ne participe pas à la révélation.');
    need(typeof data.drink === 'boolean' && !(player.id in room.votes), 'Votre choix est déjà enregistré.');
    room.votes[player.id]=data.drink;
    if (room.players.every(p => p.id === room.reader || room.votes[p.id] === true)) {room.stage='public'; log(room,'La question est révélée au groupe.');} else log(room,'Une réponse a été enregistrée.');
    return;
  }
  throw Error('Action indisponible.');
}
function finish(room) {room.phase='finished';log(room,'Fin de la partie.');room.stage=null;room.question=null;room.votes={};}
function advanceAbsent() {return false;} // The host can always skip a card.
function snapshot(r,p) {
  const mayRead = r.phase==='playing' && (p.id===r.reader || r.stage==='public' || (p.id===r.target && r.votes[p.id]===true));
  return {myId:p.id, question:mayRead?r.question:null, choice:r.votes[p.id]??null,
    room:{clock:matchClock.clock(r),history:r.history??[],code:r.code,hostId:r.hostId,revision:r.revision,phase:r.phase,stage:r.stage,round:r.round,reader:r.reader,target:r.target,
      answers:Object.keys(r.votes).length,eligibleVoters:r.players.filter(q=>q.id!==r.reader).length,players:r.players.map(q=>({id:q.id,name:q.name,skin:q.skin,connected:present(q),ready:q.ready}))}};
}
function attachShot(io,graceMs) {
  return attachSecretGame(io,graceMs,{namespace:'/shot',createRoom,addPlayer,finish,advanceAbsent,snapshot,command});
}
module.exports={attachShot,createRoom,addPlayer,command,snapshot};
