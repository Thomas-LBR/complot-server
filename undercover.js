const { createDisconnectHandler, present } = require('./room-disconnect');
const {normalizeSkin,changeSkin}=require('./skins');
const {randomInt,randomUUID,randomBytes}=require('crypto');
const need=(ok,msg)=>{if(!ok)throw Error(msg)};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
const PAIRS='phare/balise;orage/tempête;valise/sac à dos;horloge/réveil;plume/pinceau;désert/savane;volcan/geyser;miroir/vitre;fusée/satellite;cabane/chalet;pirate/viking;couronne/diadème;ruche/fourmilière;cascade/fontaine;patinoire/piscine;hamac/transat;bougie/lampe;tramway/métro;voilier/paquebot;comète/météorite;écharpe/foulard;violon/violoncelle;tambour/batterie;grenier/cave;cinéma/théâtre;librairie/bibliothèque;médecin/infirmier;magicien/sorcier;peintre/sculpteur;cheval/zèbre;chouette/hibou;abeille/guêpe;lapin/lièvre;requin/orque;cerise/fraise;abricot/pêche;citron/pamplemousse;soupe/purée;omelette/œuf au plat;riz/semoule;chocolat/caramel;glace/sorbet;casque/chapeau;guitare/banjo;train/autobus;île/péninsule;forêt/jungle;rivière/canal;plage/dune;neige/grêle;robot/androïde;trésor/butin;carte/boussole;clé/cadenas;balai/aspirateur;parfum/déodorant;peigne/brosse;couette/couverture;fauteuil/canapé;cartable/trousse'.split(';').map(x=>x.split('/'));
const ROLES=['justice','lovers','mime','revenge','duel','ghost','boomerang','jester'];
const label=c=>({civil:'Civil',undercover:'Undercover',white:'Mr. White'}[c]);
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/œ/g,'oe').replace(/[^a-z0-9]/g,'');
const log=(r,text)=>{r.history.push({id:++r.seq,text});r.history=r.history.slice(-100)};
function createRoom(code){return {code,hostId:null,players:[],phase:'waiting',stage:'description',settings:{undercover:1,white:0,roles:[]},history:[],seq:0,revision:0,round:0,queue:[],votes:{},pending:[],tie:[],winner:null,reason:''}}
function addPlayer(r,name){const p={id:randomUUID(),token:randomBytes(24).toString('hex'),name,ready:false,connected:true,alive:true,score:0,special:[]};r.players.push(p);r.hostId ||=p.id;return p}
function finish(r,winner,reason){r.phase='finished';r.winner=winner;r.reason=reason;if(winner)r.players.forEach(p=>{if(winner==='infiltrators'?p.camp!=='civil':p.camp===winner)p.score+=({civil:2,undercover:10,white:6}[p.camp])});log(r,reason)}
function nextRound(r){r.round++;r.stage='description';r.queue=shuffle(r.players.filter(p=>p.alive).map(p=>p.id));const first=r.queue.findIndex(id=>r.players.find(p=>p.id===id).camp!=='white');if(first>0)[r.queue[0],r.queue[first]]=[r.queue[first],r.queue[0]];r.votes={};r.tie=[];r.mime=r.settings.roles.includes('mime')?r.queue[randomInt(r.queue.length)]:null;log(r,`Tour ${r.round} : chacun décrit son mot.`)}
function settle(r){if(r.pending.length){r.stage=r.pending[0].type;return}const living=r.players.filter(p=>p.alive);if(!living.some(p=>p.camp!=='civil'))return finish(r,'civil','Les Civils ont éliminé tous les infiltrés.');if(living.filter(p=>p.camp==='civil').length<=1)return finish(r,'infiltrators','Il ne reste au plus qu’un Civil : les infiltrés gagnent.');nextRound(r)}
function eliminate(r,id,byVote=false){const p=r.players.find(p=>p.id===id);if(!p?.alive)return;p.alive=false;log(r,`${p.name} est éliminé : ${label(p.camp)}.`);if(byVote&&!r.firstVote){r.firstVote=true;if(p.special.includes('jester')){p.score+=4;log(r,p.name+' est Fou de Joie : +4 points.')}}
 if(p.special.includes('duel')&&!r.duelDone){r.duelDone=true;const other=r.players.find(q=>q.id!==p.id&&q.special.includes('duel'));p.score-=2;if(other)other.score+=2;log(r,'Le duel est terminé : −2 / +2 points.');}
 if(p.camp==='white')r.pending.push({type:'white',id:p.id});if(p.special.includes('revenge'))r.pending.push({type:'revenge',id:p.id});
 if(p.special.includes('lovers')){const partner=r.players.find(q=>q.id!==p.id&&q.special.includes('lovers'));if(partner?.alive){log(r,`${p.name} et ${partner.name} étaient amoureux.`);eliminate(r,partner.id)}}}
function tally(r,reflected=false){const counts={};Object.values(r.votes).forEach(id=>counts[id]=(counts[id]||0)+1);const max=Math.max(...Object.values(counts));const top=Object.keys(counts).filter(id=>counts[id]===max);const b=r.players.find(p=>top.includes(p.id)&&p.special.includes('boomerang')&&!p.bounced);if(!reflected&&top.length===1&&b){b.bounced=true;for(const [v,target]of Object.entries(r.votes))if(target===b.id)r.votes[v]=v;log(r,`${b.name} : les votes rebondissent !`);return tally(r,true)}
 r.results={...counts};r.tie=top.filter(id=>r.players.some(p=>p.id===id&&p.alive));if(!r.tie.length){log(r,'Aucun joueur vivant à éliminer.');return nextRound(r)}if(r.tie.length>1){r.stage=r.justice?'justice':'revote';log(r,'Égalité : '+(r.justice?'la Déesse tranche.':'nouveau vote entre les ex æquo.'));r.votes={};return}eliminate(r,r.tie[0],true);settle(r)}
function start(r,p){need(r.phase==='waiting'&&p.id===r.hostId,'L’hôte lance la partie.');const n=r.players.length,s=r.settings;need(n>=3&&n<=20&&r.players.every(p=>p.ready&&p.connected),'Il faut 3 à 20 joueurs prêts et connectés.');need(s.undercover+s.white>=1&&s.undercover+s.white<n-1,'Gardez au moins deux Civils et un infiltré.');need(n>=5||!s.roles.some(x=>['lovers','revenge','duel'].includes(x)),'Amoureux, Vengeuse et Duellistes demandent cinq joueurs.');r.pair=shuffle([...PAIRS[randomInt(PAIRS.length)]]);const camps=shuffle([...Array(s.undercover).fill('undercover'),...Array(s.white).fill('white'),...Array(n-s.undercover-s.white).fill('civil')]);r.players.forEach((q,i)=>Object.assign(q,{camp:camps[i],special:[],alive:true,bounced:false}));for(const role of s.roles){if(role==='mime')continue;shuffle([...r.players]).slice(0,['lovers','duel'].includes(role)?2:1).forEach(q=>q.special.push(role))}r.justice=r.players.find(q=>q.special.includes('justice'))?.id||null;Object.assign(r,{phase:'playing',history:[],seq:0,round:0,pending:[],firstVote:false,duelDone:false,winner:null,reason:'',results:{}});nextRound(r);if(r.justice)log(r,'Déesse de la Justice : '+r.players.find(q=>q.id===r.justice).name)}
function command(r,p,event,d={}){
 if(event==='ready'){need(r.phase==='waiting','La partie a commencé.');p.ready=!p.ready;return}
 if(event==='settings'){need(p.id===r.hostId&&r.phase==='waiting','Réglages réservés à l’hôte.');need(Number.isInteger(d.undercover)&&d.undercover>=0&&d.undercover<=8&&Number.isInteger(d.white)&&d.white>=0&&d.white<=5&&Array.isArray(d.roles)&&d.roles.every(x=>ROLES.includes(x)),'Réglages invalides.');r.settings={undercover:d.undercover,white:d.white,roles:[...new Set(d.roles)]};r.players.forEach(q=>q.ready=false);return}
 if(event==='start')return start(r,p);
 if(event==='rematch'){need(p.id===r.hostId&&r.phase==='finished','Action réservée à l’hôte après la partie.');r.phase='waiting';r.pair=null;r.players.forEach(q=>{q.ready=false;q.special=[];delete q.camp});return}
 if(event==='abort'){need(p.id===r.hostId&&r.phase==='playing','Action réservée à l’hôte.');return finish(r,null,'Partie interrompue.')}
 need(r.phase==='playing','La partie est terminée.');
 if(event==='describe'){need(r.stage==='description'&&r.queue[0]===p.id,'Attendez votre tour.');const clue=typeof d.clue==='string'?d.clue.trim().slice(0,120):'';need(clue||r.mime===p.id,'Écrivez un indice.');log(r,`${p.name} : ${r.mime===p.id?'a mimé son mot':clue}`);r.queue.shift();if(!r.queue.length)r.stage='discussion';return}
 if(event==='openVote'){need(r.stage==='discussion'&&p.id===r.hostId,'L’hôte ouvre les votes après discussion.');r.stage='vote';r.votes={};return}
 if(event==='vote'){need(['vote','revote'].includes(r.stage)&&(p.alive||p.special.includes('ghost'))&&!r.votes[p.id],'Vote indisponible.');need(d.id!==p.id&&r.players.some(q=>q.id===d.id&&q.alive)&&(r.stage!=='revote'||r.tie.includes(d.id)),'Cible invalide.');r.votes[p.id]=d.id;if(r.players.filter(q=>q.alive||q.special.includes('ghost')).every(q=>r.votes[q.id]))tally(r);return}
 if(event==='justice'){need(r.stage==='justice'&&p.id===r.justice&&r.tie.includes(d.id),'Choix réservé à la Déesse parmi les ex æquo.');eliminate(r,d.id,true);settle(r);return}
 if(event==='white'){need(r.stage==='white'&&r.pending[0]?.id===p.id,'Ce n’est pas votre tentative.');need(typeof d.word==='string'&&d.word.trim()&&d.word.length<=80,'Donnez votre réponse.');r.pending.shift();if(norm(d.word)===norm(r.pair[0]))return finish(r,'white',p.name+' a trouvé le mot des Civils !');log(r,p.name+' n’a pas trouvé le mot.');settle(r);return}
 if(event==='revenge'){need(r.stage==='revenge'&&r.pending[0]?.id===p.id,'Choix réservé à la Vengeuse.');need(d.id===null||r.players.some(q=>q.id===d.id&&q.alive),'Cible invalide.');r.pending.shift();if(d.id)eliminate(r,d.id);settle(r);return}
 need(false,'Action inconnue.');
}
function snapshot(r,p){const done=r.phase==='finished',active=r.phase==='playing';return {myId:p.id,secret:r.phase==='waiting'?null:{word:p.camp==='white'?null:r.pair?.[p.camp==='civil'?0:1],special:p.special,lover:p.special.includes('lovers')?r.players.find(q=>q.id!==p.id&&q.special.includes('lovers'))?.name:null,duelist:p.special.includes('duel')?r.players.find(q=>q.id!==p.id&&q.special.includes('duel'))?.name:null},room:{code:r.code,hostId:r.hostId,revision:r.revision,settings:r.settings,phase:r.phase,stage:r.stage,round:r.round,speaker:r.queue[0]||null,mime:r.mime,justice:r.justice,pending:r.pending[0]||null,tie:r.tie,voted:Object.keys(r.votes),results:r.results||{},history:r.history,winner:r.winner,reason:r.reason,pair:done?r.pair:null,paused:false,players:r.players.map(q=>({id:q.id,name:q.name,skin:normalizeSkin(q.skin),ready:q.ready,connected:present(q),alive:q.alive,score:q.score,camp:done||!q.alive?q.camp:null,special:done?q.special:[]}))}}}

function advanceAbsent(r, away) {
  if (r.phase!=='playing') return false;
  const find=id=>r.players.find(p=>p.id===id);
  if (r.stage==='description'&&away(find(r.queue[0]))) {
    log(r,find(r.queue.shift()).name+' passe sa description (en veille).');
    if (!r.queue.length) r.stage='discussion';
  } else if (['vote','revote'].includes(r.stage)) {
    const voters=r.players.filter(p=>p.alive||p.special.includes('ghost'));
    if (!voters.some(away)||!voters.every(p=>r.votes[p.id]||away(p))) return false;
    if (Object.keys(r.votes).length) tally(r); else nextRound(r);
  } else if (r.stage==='justice'&&away(find(r.justice))) {
    r.stage='revote';r.votes={};
    log(r,'La Déesse est en veille : nouveau vote entre les ex æquo.');
  } else if (['white','revenge'].includes(r.stage)&&away(find(r.pending[0]?.id))) {
    log(r,find(r.pending.shift().id).name+' passe son pouvoir (en veille).');
    settle(r);
  } else return false;
  r.revision++;
  return true;
}
function attachUndercover(io, reconnectGraceMs){const ns=io.of('/undercover'),rooms=new Map(),sessions=new Map();const publish=r=>{departures.advance(r);for(const p of r.players)if(p.connected)ns.to(p.socketId).emit('state',snapshot(r,p));};
 const departures = createDisconnectHandler({ server:io.httpServer, rooms, publish, graceMs:reconnectGraceMs, advance:advanceAbsent });
 ns.on('connection',s=>{let session=sessions.get(s.handshake.auth?.token);const context=()=>{const r=session&&rooms.get(session.code),p=r?.players.find(p=>p.id===session.id);return p&&p.socketId===s.id?{r,p}:null;};
 if(session){const r=rooms.get(session.code),p=r?.players.find(p=>p.id===session.id);if(p){departures.cancel(p);const old=ns.sockets.get(p.socketId);p.socketId=s.id;p.connected=true;old?.disconnect(true);s.emit('session',p.token);publish(r);}else{session=null;s.emit('expired');}}else if(s.handshake.auth?.token)s.emit('expired');
 let last=0;s.on('command',(packet={})=>{try{need(packet&&typeof packet==='object'&&!Array.isArray(packet),'Commande invalide.');const {event,data={},revision}=packet;need(typeof event==='string'&&data&&typeof data==='object'&&!Array.isArray(data),'Commande invalide.');need(Date.now()-last>=70,'Un instant…');last=Date.now();const ctx=context();
 if(event==='create'||event==='join'){need(!ctx,'Quittez votre salle actuelle.');const name=String(data.name||'').trim().slice(0,20);need(name,'Choisissez un nom.');let r;if(event==='create'){need(rooms.size<300,'Le serveur est complet.');let code;do{code=randomBytes(3).toString('hex').slice(0,5).toUpperCase();}while(rooms.has(code));r=createRoom(code);rooms.set(code,r);}else{r=rooms.get(String(data.code||'').trim().toUpperCase());need(r&&r.phase==='waiting','Salle introuvable ou partie déjà commencée.');need(r.players.length<20,'Salle complète (20 joueurs).');need(!r.players.some(p=>p.name.toLowerCase()===name.toLowerCase()),'Ce nom est déjà pris.');}const p=addPlayer(r,name);p.skin=normalizeSkin(data.skin);p.socketId=s.id;session={code:r.code,id:p.id};sessions.set(p.token,session);r.revision++;s.emit('session',p.token);publish(r);return;}
 need(ctx,'Rejoignez une salle.');const {r,p}=ctx;if(event==='skin'){changeSkin(r,p,data.skin);publish(r);return;}if(event==='sync'){publish(r);return;}need(revision===r.revision,'La table a changé. Réessayez avec son nouvel état.');
 if(event==='leave'){sessions.delete(p.token);r.players=r.players.filter(q=>q!==p);session=null;s.emit('left');if(r.phase==='playing')finish(r,null,p.name+' a quitté : mission interrompue.');if(r.hostId===p.id)r.hostId=r.players.find(p=>p.connected)?.id||r.players[0]?.id||null;r.revision++;if(!r.players.length)rooms.delete(r.code);else publish(r);return;}
 if(event==='remove'){need(p.id===r.hostId,'Action réservée à l’hôte.');const q=r.players.find(q=>q.id===data.id);need(q&&q.id!==p.id,'Choisissez un autre joueur.');sessions.delete(q.token);ns.to(q.socketId).emit('left');q.socketId=null;q.connected=false;r.players=r.players.filter(p=>p!==q);if(r.phase==='playing')finish(r,null,q.name+' a été retiré : manche interrompue. Relancez depuis cette salle.');}else command(r,p,event,data);r.revision++;publish(r);
 }catch(e){s.emit('errorMessage',e.message);const ctx=context();if(ctx)s.emit('state',snapshot(ctx.r,ctx.p));}});
 s.on('presence',away=>{const ctx=context();if(ctx)departures.presence(ctx,away);});s.on('disconnect',()=>{const ctx=context();if(ctx)departures.disconnect(ctx);});
 });
 const timer=setInterval(()=>{for(const r of rooms.values()){if(r.players.some(p=>p.connected))r.emptySince=null;else if(!r.emptySince)r.emptySince=Date.now();else if(Date.now()-r.emptySince>3600000){r.players.forEach(p=>sessions.delete(p.token));rooms.delete(r.code);}}},60000);timer.unref();io.httpServer?.on('close',()=>clearInterval(timer));return {rooms,sessions};
}

module.exports={createRoom,addPlayer,start,command,snapshot,attachUndercover};