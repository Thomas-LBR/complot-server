const matchClock = require('./match-clock');
const { present } = require('./room-disconnect');
const {normalizeSkin}=require('./skins');
const {randomInt,randomUUID,randomBytes}=require('crypto');
const need=(ok,msg)=>{if(!ok)throw Error(msg)};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
const PAIRS='phare/balise;orage/tempête;valise/sac à dos;horloge/réveil;plume/pinceau;désert/savane;volcan/geyser;miroir/vitre;fusée/satellite;cabane/chalet;pirate/viking;couronne/diadème;ruche/fourmilière;cascade/fontaine;patinoire/piscine;hamac/transat;bougie/lampe;tramway/métro;voilier/paquebot;comète/météorite;écharpe/foulard;violon/violoncelle;tambour/batterie;grenier/cave;cinéma/théâtre;librairie/bibliothèque;médecin/infirmier;magicien/sorcier;peintre/sculpteur;cheval/zèbre;chouette/hibou;abeille/guêpe;lapin/lièvre;requin/orque;cerise/fraise;abricot/pêche;citron/pamplemousse;soupe/purée;omelette/œuf au plat;riz/semoule;chocolat/caramel;glace/sorbet;casque/chapeau;guitare/banjo;train/autobus;île/péninsule;forêt/jungle;rivière/canal;plage/dune;neige/grêle;robot/androïde;trésor/butin;carte/boussole;clé/cadenas;balai/aspirateur;parfum/déodorant;peigne/brosse;couette/couverture;fauteuil/canapé;cartable/trousse'.split(';').map(x=>x.split('/'));
const categories={
  Tout:PAIRS,
  Nature:PAIRS.filter((_,i)=>[1,5,6,12,13,19,45,46,47,48,49].includes(i)),
  Animaux:PAIRS.slice(29,34), Cuisine:PAIRS.slice(34,42),
  Objets:PAIRS.filter((_,i)=>[2,3,4,7,11,15,16,20,42,52,53,54,55,56,57,58,59].includes(i)),
  Culture:PAIRS.filter((_,i)=>[10,21,22,24,25,26,27,28,43,50,51].includes(i))
};
const defaults={category:'Tout',clueTime:0,talkTime:0,voteTime:0,whiteTime:0};
const recommended=n=>({undercover:Math.max(1,Math.floor(n/4)),white:n>=6?1:0});
function setStage(r,stage){
 r.stage=stage;
 const key={description:'clueTime',discussion:'talkTime',vote:'voteTime',revote:'voteTime',justice:'voteTime',white:'whiteTime'}[stage];
 const seconds=r.settings[key];
 r.deadline=seconds?Date.now()+seconds*1000:null;
 if(stage==='vote'||stage==='revote'){r.ballot++;r.votes={};}
}
function describe(r,p,text,skipped=false){
 const entry={id:p.id,round:r.round,order:r.order.indexOf(p.id)+1,at:Date.now(),text,skipped};
 r.clues.push(entry);
 log(r,p.name+' · '+text);
 r.queue.shift();
 setStage(r,r.queue.length?'description':'discussion');
 if(!r.queue.length)log(r,'Discussion · comparez les indices.');
}
const voters=r=>r.players.filter(p=>p.alive||p.special.includes('ghost'));
const ROLES=['justice','lovers','mime','revenge','duel','ghost','boomerang','jester'];
const label=c=>({civil:'Civil',undercover:'Undercover',white:'Mr. White'}[c]);
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/œ/g,'oe').replace(/[^a-z0-9]/g,'');
const log=(r,text)=>{r.history.push(matchClock.record(r,{id:++r.seq,text}));r.history=r.history.slice(-100)};
function createRoom(code){return {code,hostId:null,players:[],phase:'waiting',stage:'description',deadline:null,ballot:0,clues:[],order:[],eliminations:[],polls:[],settings:{...defaults,undercover:1,white:0,roles:[]},history:[],seq:0,revision:0,round:0,queue:[],votes:{},pending:[],tie:[],winner:null,reason:''}}
function addPlayer(r,name){const p={id:randomUUID(),token:randomBytes(24).toString('hex'),name,ready:false,connected:true,alive:true,score:0,special:[]};r.players.push(p);r.hostId ||=p.id;return p}
function finish(r,winner,reason){r.phase='finished';r.deadline=null;r.winner=winner;r.reason=reason;if(winner)r.players.forEach(p=>{if(winner==='infiltrators'?p.camp!=='civil':p.camp===winner)p.score+=({civil:2,undercover:10,white:6}[p.camp])});log(r,reason)}
function nextRound(r){r.round++;setStage(r,'description');r.queue=shuffle(r.players.filter(p=>p.alive).map(p=>p.id));const first=r.queue.findIndex(id=>r.players.find(p=>p.id===id).camp!=='white');if(first>0)[r.queue[0],r.queue[first]]=[r.queue[first],r.queue[0]];r.order=[...r.queue];r.votes={};r.tie=[];r.mime=r.settings.roles.includes('mime')?r.queue[randomInt(r.queue.length)]:null;log(r,`Tour ${r.round} : chacun décrit son mot.`)}
function settle(r){if(r.pending.length){setStage(r,r.pending[0].type);return}const living=r.players.filter(p=>p.alive);if(!living.some(p=>p.camp!=='civil'))return finish(r,'civil','Les Civils ont éliminé tous les infiltrés.');if(living.filter(p=>p.camp==='civil').length<=1)return finish(r,'infiltrators','Il ne reste au plus qu’un Civil : les infiltrés gagnent.');nextRound(r)}
function eliminate(r,id,byVote=false){const p=r.players.find(p=>p.id===id);if(!p?.alive)return;p.alive=false;r.eliminations.push({id,round:r.round,at:Date.now(),camp:p.camp});log(r,`${p.name} est éliminé : ${label(p.camp)}.`);if(byVote&&!r.firstVote){r.firstVote=true;if(p.special.includes('jester')){p.score+=4;log(r,p.name+' est Fou de Joie : +4 points.')}}
 if(p.special.includes('duel')&&!r.duelDone){r.duelDone=true;const other=r.players.find(q=>q.id!==p.id&&q.special.includes('duel'));p.score-=2;if(other)other.score+=2;log(r,'Le duel est terminé : −2 / +2 points.');}
 if(p.camp==='white')r.pending.push({type:'white',id:p.id});if(p.special.includes('revenge'))r.pending.push({type:'revenge',id:p.id});
 if(p.special.includes('lovers')){const partner=r.players.find(q=>q.id!==p.id&&q.special.includes('lovers'));if(partner?.alive){log(r,'Une seconde élimination suit.');eliminate(r,partner.id)}}}
function tally(r,reflected=false){const counts={};Object.values(r.votes).forEach(id=>counts[id]=(counts[id]||0)+1);const max=Math.max(...Object.values(counts));const top=Object.keys(counts).filter(id=>counts[id]===max);const b=r.players.find(p=>top.includes(p.id)&&p.special.includes('boomerang')&&!p.bounced);if(!reflected&&top.length===1&&b){b.bounced=true;for(const [v,target]of Object.entries(r.votes))if(target===b.id)r.votes[v]=v;log(r,`${b.name} : les votes rebondissent !`);return tally(r,true)}
 r.results={...counts};
 r.polls.push({round:r.round,at:Date.now(),counts,ballot:r.ballot,reflected});
 log(r,'Résultat · '+r.players.filter(p=>counts[p.id]).map(p=>p.name+' '+counts[p.id]).join(' · '));
r.tie=top.filter(id=>r.players.some(p=>p.id===id&&p.alive));if(!r.tie.length){log(r,'Aucun joueur vivant à éliminer.');return nextRound(r)}if(r.tie.length>1){setStage(r,r.justice?'justice':'revote');log(r,'Égalité : '+(r.justice?'la Déesse tranche.':'nouveau vote entre les ex æquo.'));r.votes={};return}eliminate(r,r.tie[0],true);settle(r)}
function start(r,p){need(r.phase==='waiting'&&p.id===r.hostId,'L’hôte lance la partie.');const n=r.players.length,s=r.settings;need(n>=3&&n<=20&&r.players.every(p=>p.ready&&present(p)),'Il faut 3 à 20 joueurs prêts et connectés.');need(s.undercover+s.white>=1&&s.undercover+s.white<n-1,'Gardez au moins deux Civils et un infiltré.');need(n>=5||!s.roles.some(x=>['lovers','revenge','duel'].includes(x)),'Amoureux, Vengeuse et Duellistes demandent cinq joueurs.');const pool=categories[s.category||'Tout'].filter(pair=>!pair.includes(r.previous));
 r.pair=shuffle([...pool[randomInt(pool.length)]]);
 r.previous=r.pair[0];
 r.clues=[];r.eliminations=[];r.polls=[];r.match=randomUUID();
const camps=shuffle([...Array(s.undercover).fill('undercover'),...Array(s.white).fill('white'),...Array(n-s.undercover-s.white).fill('civil')]);r.players.forEach((q,i)=>Object.assign(q,{camp:camps[i],special:[],alive:true,bounced:false}));for(const role of s.roles){if(role==='mime')continue;shuffle([...r.players]).slice(0,['lovers','duel'].includes(role)?2:1).forEach(q=>q.special.push(role))}r.justice=r.players.find(q=>q.special.includes('justice'))?.id||null;Object.assign(r,{phase:'playing',history:[],seq:0,round:0,pending:[],firstVote:false,duelDone:false,winner:null,reason:'',results:{}});matchClock.begin(r);nextRound(r);if(r.justice)log(r,'Déesse de la Justice : '+r.players.find(q=>q.id===r.justice).name)}
function command(r,p,event,d={}){
 if(event==='ready'){need(r.phase==='waiting','La partie a commencé.');if(d.readyAt!==undefined)need(Number.isInteger(d.readyAt)&&d.readyAt>=(p.readySince??0)&&d.readyAt<=r.revision,'Confirme de nouveau.');
 p.ready=!p.ready;p.readySince=r.revision+1;return}
 if(event==='settings'){need(p.id===r.hostId&&r.phase==='waiting','Réglages réservés à l’hôte.');need(Number.isInteger(d.undercover)&&d.undercover>=0&&d.undercover<=8&&Number.isInteger(d.white)&&d.white>=0&&d.white<=5&&Array.isArray(d.roles)&&d.roles.every(x=>ROLES.includes(x)),'Réglages invalides.');const settings={...defaults,undercover:d.undercover,white:d.white,roles:[...new Set(d.roles)]};
 for(const k of Object.keys(defaults))if(d[k]!==undefined)settings[k]=d[k];
 need(typeof settings.category==='string'&&Object.hasOwn(categories,settings.category)&&['clueTime','talkTime','voteTime','whiteTime'].every(k=>[0,15,30,60,90,120,180].includes(settings[k])),'Catégorie ou durée invalide.');
 r.settings=settings;r.players.forEach(q=>{q.ready=false;q.readySince=r.revision+1});return}
 if(event==='start')return start(r,p);
 if(event==='rematch'){need(p.id===r.hostId&&r.phase==='finished','Action réservée à l’hôte après la partie.');Object.assign(r,{phase:'waiting',pair:null,match:null,round:0,deadline:null,order:[],clues:[],polls:[],eliminations:[],results:{},queue:[],pending:[],votes:{},history:[],winner:null,reason:'',tie:[],justice:null,mime:null});r.players.forEach(q=>{q.ready=false;q.readySince=r.revision+1;q.alive=true;q.special=[];delete q.camp});return}
 if(event==='abort'){need(p.id===r.hostId&&r.phase==='playing','Action réservée à l’hôte.');return finish(r,null,'Partie interrompue.')}
 need(r.phase==='playing','La partie est terminée.');
 if(event==='describe'){need(r.stage==='description'&&r.queue[0]===p.id,'Attendez votre tour.');const clue=typeof d.clue==='string'?d.clue.trim().slice(0,120):'';need(clue||r.mime===p.id,'Écrivez un indice.');return describe(r,p,r.mime===p.id?'Mime':clue)}
 if(event==='openVote'){need(r.stage==='discussion'&&p.id===r.hostId,'L’hôte ouvre les votes après discussion.');setStage(r,'vote');log(r,'Ouverture du vote.');return}
 if(event==='vote'){need(['vote','revote'].includes(r.stage)&&(p.alive||p.special.includes('ghost'))&&!r.votes[p.id],'Vote indisponible.');need(d.id!==p.id&&r.players.some(q=>q.id===d.id&&q.alive)&&(r.stage!=='revote'||r.tie.includes(d.id)),'Cible invalide.');need(d.ballot===undefined||d.ballot===r.ballot,'Ce vote est clos.');r.votes[p.id]=d.id;if(r.players.filter(q=>q.alive||q.special.includes('ghost')).every(q=>r.votes[q.id]))tally(r);return}
 if(event==='justice'){need(r.stage==='justice'&&p.id===r.justice&&r.tie.includes(d.id),'Choix réservé à la Déesse parmi les ex æquo.');eliminate(r,d.id,true);settle(r);return}
 if(event==='white'){need(r.stage==='white'&&r.pending[0]?.id===p.id,'Ce n’est pas votre tentative.');need(typeof d.word==='string'&&d.word.trim()&&d.word.length<=80,'Donnez votre réponse.');r.pending.shift();if(norm(d.word)===norm(r.pair[0]))return finish(r,'white',p.name+' a trouvé le mot des Civils !');log(r,p.name+' n’a pas trouvé le mot.');settle(r);return}
 if(event==='revenge'){need(r.stage==='revenge'&&r.pending[0]?.id===p.id,'Choix réservé à la Vengeuse.');need(d.id===null||r.players.some(q=>q.id===d.id&&q.alive),'Cible invalide.');r.pending.shift();if(d.id)eliminate(r,d.id);settle(r);return}
 need(false,'Action inconnue.');
}
function snapshot(r,p){const done=r.phase==='finished';
 return {myId:p.id,hasVoted:!!r.votes[p.id],secret:r.phase==='waiting'?null:{word:p.camp==='white'?null:r.pair?.[p.camp==='civil'?0:1],special:p.special,lover:p.special.includes('lovers')?r.players.find(q=>q.id!==p.id&&q.special.includes('lovers'))?.name:null,duelist:p.special.includes('duel')?r.players.find(q=>q.id!==p.id&&q.special.includes('duel'))?.name:null},room:{code:r.code,hostId:r.hostId,revision:r.revision,settings:r.settings,phase:r.phase,stage:r.stage,round:r.round,speaker:r.queue[0]||null,mime:r.mime,justice:r.justice,pending:r.pending[0]||null,tie:r.tie,match:r.match,order:r.order,clues:r.clues,eliminations:r.eliminations,polls:r.polls,
 deadline:r.deadline,ballot:r.ballot,voteCount:Object.keys(r.votes).length,voterCount:voters(r).length,
 categories:Object.keys(categories),recommended:recommended(r.players.length),results:r.results||{},clock:matchClock.clock(r),history:r.history,winner:r.winner,reason:r.reason,pair:done?r.pair:null,paused:false,players:r.players.map(q=>({id:q.id,name:q.name,skin:normalizeSkin(q.skin),ready:q.ready,connected:present(q),alive:q.alive,score:q.score,camp:done||!q.alive?q.camp:null,special:done?q.special:[]}))}}}

function advanceAbsent(r, away) {
  if (r.phase!=='playing') return false;
  const find=id=>r.players.find(p=>p.id===id);
  if (r.stage==='description'&&away(find(r.queue[0]))) {
    describe(r,find(r.queue[0]),'En veille',true);
  } else if (['vote','revote'].includes(r.stage)) {
    const voters=r.players.filter(p=>p.alive||p.special.includes('ghost'));
    if (!voters.some(away)||!voters.every(p=>r.votes[p.id]||away(p))) return false;
    if (Object.keys(r.votes).length) tally(r); else nextRound(r);
  } else if (r.stage==='justice'&&away(find(r.justice))) {
    setStage(r,'revote');
    log(r,'La Déesse est en veille : nouveau vote entre les ex æquo.');
  } else if (['white','revenge'].includes(r.stage)&&away(find(r.pending[0]?.id))) {
    log(r,find(r.pending.shift().id).name+' passe son pouvoir (en veille).');
    settle(r);
  } else return false;
  r.revision++;
  return true;
}
function expire(r,now=Date.now()){
 if(r.phase!=='playing'||!r.deadline||now<r.deadline)return false;
 const find=id=>r.players.find(p=>p.id===id);
 if(r.stage==='description')describe(r,find(r.queue[0]),'Temps écoulé',true);
 else if(r.stage==='discussion'){setStage(r,'vote');log(r,'Fin de la discussion · vote ouvert.')}
 else if(['vote','revote'].includes(r.stage)){
   if(Object.keys(r.votes).length)tally(r);
   else {log(r,'Aucun vote · nouveau tour.');nextRound(r)}
 }else if(r.stage==='justice'){setStage(r,'revote');log(r,'Temps écoulé · nouveau vote.')}
 else if(r.stage==='white'){log(r,find(r.pending.shift().id).name+' n’a pas répondu à temps.');settle(r)}
 else return false;
 r.revision++;return true;
}
function acceptRevision(r,event,d,rev){
 if(!Number.isInteger(rev)||rev<0||rev>=r.revision)return false;
 return event==='vote'&&d.ballot===r.ballot&&['vote','revote'].includes(r.stage)
   ||event==='ready'&&r.phase==='waiting'&&d.readyAt===rev;
}
function attachUndercover(io, graceMs) {
  return require('./secret-room').attachSecretGame(io, graceMs, {
    namespace:'/undercover',createRoom,addPlayer,finish,advanceAbsent,snapshot,command,expire,acceptRevision
  });
}
module.exports={createRoom,addPlayer,start,command,snapshot,expire,acceptRevision,attachUndercover};