const { createDisconnectHandler, present } = require('./room-disconnect');
const {normalizeSkin,changeSkin}=require('./skins');
const {randomInt,randomUUID,randomBytes}=require('crypto');
const WORDS=require('./codenames-words.json');
const need=(ok,message)=>{if(!ok)throw Error(message)};
const other=t=>t==='red'?'blue':'red';
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/œ/g,'oe').toLowerCase();
function createRoom(code){return {code,hostId:null,players:[],mode:'classic',turns:9,errors:9,phase:'waiting',stage:'clue',team:null,board:[],keys:null,clue:null,guesses:0,limit:null,innocent:9,closed:0,completed:0,sudden:false,winner:null,reason:'',history:[],seq:0,revision:0,penalized:false};}
function addPlayer(r,name){const team=r.players.filter(p=>p.team==='red').length<=r.players.filter(p=>p.team==='blue').length?'red':'blue';const p={id:randomUUID(),token:randomBytes(24).toString('hex'),name,team,role:r.players.some(p=>p.team===team)?'agent':'spy',ready:false,connected:true};r.players.push(p);r.hostId ||=p.id;return p;}
const log=(r,text)=>{r.history.push({id:++r.seq,text});r.history=r.history.slice(-100);};
const remaining=(r,t)=>r.board.filter((b,i)=>!b.revealed&&r.keys[t][i]===(r.mode==='duo'?'green':t)).length;
function finish(r,winner,reason){r.phase='finished';r.winner=winner;r.reason=reason;log(r,reason);}
function makeDuoKey(){
 // Joint distribution: 3 shared agents; 1 shared assassin; asymmetric agents/assassins.
 const pairs=[];for(const [a,b,n] of [['green','green',3],['green','neutral',5],['neutral','green',5],['green','assassin',1],['assassin','green',1],['assassin','assassin',1],['assassin','neutral',1],['neutral','assassin',1],['neutral','neutral',7]])for(let i=0;i<n;i++)pairs.push([a,b]);
 shuffle(pairs);return {red:pairs.map(p=>p[0]),blue:pairs.map(p=>p[1])};
}
function start(r,p){need(p.id===r.hostId&&r.phase==='waiting','L’hôte lance la partie depuis le salon.');need(r.players.every(p=>p.ready&&p.connected),'Tous les joueurs doivent être prêts et connectés.');
 for(const t of ['red','blue']){const group=r.players.filter(p=>p.team===t);need(group.length>0,'Il faut des joueurs des deux côtés.');if(r.mode==='classic'){need(group.filter(p=>p.role==='spy').length===1,'Chaque équipe doit avoir exactement un maître-espion.');need(group.some(p=>p.role==='agent'),'Chaque équipe doit avoir au moins un agent.');}}
 r.board=shuffle([...WORDS]).slice(0,25).map(word=>({word:word.toLocaleUpperCase('fr-FR'),revealed:null,missed:[]}));r.team=r.mode==='duo'?null:(randomInt(2)?'red':'blue');
 if(r.mode==='duo')r.keys=makeDuoKey();else{const key=shuffle([...Array(9).fill(r.team),...Array(8).fill(other(r.team)),...Array(7).fill('neutral'),'assassin']);r.keys={red:key,blue:key};}
 Object.assign(r,{phase:'playing',stage:'clue',clue:null,guesses:0,limit:null,innocent:r.errors,closed:r.turns-r.errors,completed:0,sudden:false,winner:null,reason:'',history:[],seq:0,penalized:false});log(r,r.mode==='duo'?'Mission Duo : un des deux côtés peut donner le premier indice.':'La mission commence : équipe '+r.team+'.');
}
function spend(r,miss){if(miss){if(r.innocent>0)r.innocent--;else if(r.closed>=2)r.closed-=2;else{finish(r,'loss','Plus assez de jetons Temps pour cette erreur.');return;}}else{if(r.closed>0)r.closed--;else if(r.innocent>0)r.innocent--;r.completed++;}}
function endTurn(r,miss=false){if(r.mode==='classic'){r.team=other(r.team);r.stage='clue';r.clue=null;r.guesses=0;return;}spend(r,miss);if(r.phase==='finished')return;if(r.innocent+r.closed===0){r.sudden=true;r.stage='sudden';r.clue=null;log(r,'MORT SUBITE : plus d’indice. Toute erreur termine la mission.');return;}const candidate=other(r.team);r.team=remaining(r,candidate)>0?candidate:r.team;r.stage='clue';r.clue=null;r.guesses=0;}
function mayClue(r,p){return r.phase==='playing'&&r.stage==='clue'&&(r.mode==='duo'?(r.team===null||r.team===p.team)&&remaining(r,p.team)>0:p.team===r.team&&p.role==='spy');}
function mayGuess(r,p){if(r.phase!=='playing')return false;if(r.mode==='classic')return r.stage==='guess'&&p.team===r.team&&p.role==='agent';return r.stage==='sudden'?remaining(r,other(p.team))>0:r.stage==='guess'&&p.team===other(r.team);}
function command(r,p,event,d={}){
 if(event==='ready'){need(r.phase==='waiting','La partie a commencé.');p.ready=!p.ready;return;}
 if(event==='seat'){need(r.phase==='waiting','Les rôles sont fixés pendant la partie.');need(['red','blue'].includes(d.team)&&['spy','agent'].includes(d.role),'Équipe ou rôle invalide.');p.team=d.team;p.role=d.role;p.ready=false;return;}
 if(event==='settings'){need(p.id===r.hostId&&r.phase==='waiting','Réglages réservés à l’hôte dans le salon.');need(['classic','duo'].includes(d.mode),'Mode invalide.');need(Number.isInteger(d.turns)&&d.turns>=5&&d.turns<=11&&Number.isInteger(d.errors)&&d.errors>=0&&d.errors<=d.turns,'Paramètres de mission invalides.');r.mode=d.mode;r.turns=d.turns;r.errors=d.errors;r.players.forEach(p=>p.ready=false);return;}
 if(event==='start')return start(r,p);
 if(event==='rematch'){need(p.id===r.hostId&&r.phase==='finished','L’hôte peut rouvrir le salon après la partie.');r.phase='waiting';r.board=[];r.keys=null;r.players.forEach(p=>p.ready=false);return;}
 if(event==='abort'){need(p.id===r.hostId&&r.phase==='playing','Action réservée à l’hôte.');return finish(r,null,'La mission a été interrompue.');}
 need(r.phase==='playing','Aucune partie en cours.');
 if(event==='clue'){need(mayClue(r,p),'Ce n’est pas à vous de donner un indice.');need(typeof d.word==='string','Indice invalide.');const word=d.word.trim();need(word.length>0&&word.length<=40&&!/\s/.test(word)&&/^[\p{L}’'\-]+$/u.test(word),'Donnez un seul mot, sans chiffre.');need(!r.board.some(b=>!b.revealed&&!(r.mode==='duo'&&b.missed.length===2)&&normalize(b.word)===normalize(word)),'Ce mot est encore visible sur la table.');need((Number.isInteger(d.number)&&d.number>=0&&d.number<=25)||(r.mode==='classic'&&d.number==='unlimited'),'Nombre invalide.');r.team=p.team;r.clue={word:word.toLocaleUpperCase('fr-FR'),number:d.number,team:p.team};r.stage='guess';r.guesses=0;r.penalized=false;r.limit=r.mode==='duo'||d.number===0||d.number==='unlimited'?null:d.number+1;log(r,`${p.name} donne « ${r.clue.word} · ${d.number==='unlimited'?'∞':d.number} ».`);return;}
 if(event==='pass'){need(mayGuess(r,p)&&r.stage==='guess'&&r.guesses>0,'Devinez au moins un mot avant de passer.');log(r,p.name+' termine le tour.');return endTurn(r);}
 if(event==='invalidClue'){need(p.id===r.hostId&&r.stage==='guess'&&!r.penalized,'Pénalité indisponible.');r.penalized=true;log(r,'Indice déclaré invalide après accord des joueurs.');if(r.mode==='classic'){r.team=other(r.team);r.stage='penalty';r.clue=null;r.guesses=0;}else{if(r.closed>0)r.closed--;else if(r.innocent>0)r.innocent--;}return;}
 if(event==='penaltySkip'){need(r.mode==='classic'&&r.stage==='penalty'&&p.team===r.team&&p.role==='spy','Choix réservé au maître-espion adverse.');r.stage='clue';return;}
 if(event==='guess'||event==='penaltyCard'){
  const penalty=event==='penaltyCard';need(penalty?r.mode==='classic'&&r.stage==='penalty'&&p.team===r.team&&p.role==='spy':mayGuess(r,p),'Vous ne pouvez pas désigner de mot maintenant.');need(Number.isInteger(d.index)&&d.index>=0&&d.index<25,'Carte invalide.');const b=r.board[d.index];need(!b.revealed&&!b.missed.includes(p.team),'Cette carte a déjà été traitée pour votre côté.');const keyTeam=r.mode==='duo'?other(p.team):p.team,color=r.keys[keyTeam][d.index];if(penalty)need(color===p.team,'Choisissez un mot de votre couleur.');r.guesses++;log(r,p.name+' désigne '+b.word+' : '+({red:'rouge',blue:'bleu',green:'agent',neutral:'témoin innocent',assassin:'ASSASSIN'}[color])+'.');
  if(color==='assassin'){b.revealed='assassin';return finish(r,r.mode==='duo'?'loss':other(p.team),'Un assassin a été désigné.');}
  if(r.mode==='classic'){b.revealed=color;for(const t of ['red','blue'])if(remaining(r,t)===0)return finish(r,t,'L’équipe '+(t==='red'?'rouge':'bleue')+' a trouvé tous ses agents.');if(penalty){r.stage='clue';return;}if(color!==p.team||(r.limit!==null&&r.guesses>=r.limit))endTurn(r);return;}
  if(color==='green'){b.revealed='green';if(r.board.filter(b=>b.revealed==='green').length===15){if(!r.sudden)spend(r,false);return finish(r,'win','Les 15 agents ont été retrouvés !');}if(!r.sudden&&remaining(r,keyTeam)===0){log(r,'Tous les agents de ce côté ont été trouvés.');endTurn(r);}return;}
  b.missed.push(p.team);if(r.sudden)return finish(r,'loss','Un témoin innocent en mort subite : mission échouée.');return endTurn(r,true);
 }
 need(false,'Action inconnue.');
}
function snapshot(r,p){const playing=r.phase==='playing',spy=r.mode==='duo'||p.role==='spy';return {myId:p.id,privateKey:r.keys&&(spy||r.phase==='finished')?r.keys[p.team]:null,allKeys:r.phase==='finished'?r.keys:null,canClue:mayClue(r,p),canGuess:mayGuess(r,p),room:{code:r.code,hostId:r.hostId,mode:r.mode,turns:r.turns,errors:r.errors,phase:r.phase,stage:r.stage,team:r.team,board:r.board.map(b=>({...b,missed:[...b.missed]})),clue:r.clue,guesses:r.guesses,limit:r.limit,innocent:r.innocent,closed:r.closed,sudden:r.sudden,winner:r.winner,reason:r.reason,history:r.history,revision:r.revision,penalized:r.penalized,remaining:r.keys?(r.mode==='classic'?{red:remaining(r,'red'),blue:remaining(r,'blue')}:{total:15-r.board.filter(b=>b.revealed==='green').length,redDone:remaining(r,'red')===0,blueDone:remaining(r,'blue')===0}):null,score:r.phase==='finished'&&r.winner==='win'?r.innocent+r.closed+r.completed-(r.sudden?1:0):null,paused:playing&&r.mode==='duo'&&!r.players.some(q=>present(q)&&(mayClue(r,q)||mayGuess(r,q))),players:r.players.map(q=>({id:q.id,name:q.name,skin:normalizeSkin(q.skin),team:q.team,role:q.role,ready:q.ready,connected:present(q)}))}};}
function advanceAbsent(r, away) {
  if (r.phase!=='playing'||r.mode!=='classic') return false;
  const eligible = r.players.filter(p=>r.stage==='penalty' ? p.team===r.team&&p.role==='spy' : mayClue(r,p)||mayGuess(r,p));
  if (!eligible.length||!eligible.every(away)) return false;
  if (r.stage==='penalty') r.stage='clue';
  else {
    const otherTeam=r.players.filter(p=>p.team!==r.team&&present(p));
    if (!otherTeam.some(p=>p.role==='spy')||!otherTeam.some(p=>p.role==='agent')) return false;
    endTurn(r);
  }
  r.revision++;
  log(r,'L’équipe ne peut pas répondre : la table avance.');
  return true;
}
function attachCodenames(io, reconnectGraceMs){const ns=io.of('/codenames'),rooms=new Map(),sessions=new Map();const publish=r=>{departures.advance(r);for(const p of r.players)if(p.connected)ns.to(p.socketId).emit('state',snapshot(r,p));};
 const departures = createDisconnectHandler({ server:io.httpServer, rooms, publish, graceMs:reconnectGraceMs, advance:advanceAbsent });
 ns.on('connection',s=>{let session=sessions.get(s.handshake.auth?.token);const context=()=>{const r=session&&rooms.get(session.code),p=r?.players.find(p=>p.id===session.id);return p&&p.socketId===s.id?{r,p}:null;};
 if(session){const r=rooms.get(session.code),p=r?.players.find(p=>p.id===session.id);if(p){departures.cancel(p);const old=ns.sockets.get(p.socketId);p.socketId=s.id;p.connected=true;old?.disconnect(true);s.emit('session',p.token);publish(r);}else{session=null;s.emit('expired');}}else if(s.handshake.auth?.token)s.emit('expired');
 let last=0;s.on('command',(packet={})=>{try{need(packet&&typeof packet==='object'&&!Array.isArray(packet),'Commande invalide.');const {event,data={},revision}=packet;need(typeof event==='string'&&data&&typeof data==='object'&&!Array.isArray(data),'Commande invalide.');need(Date.now()-last>=70,'Un instant…');last=Date.now();const ctx=context();
 if(event==='create'||event==='join'){need(!ctx,'Quittez votre salle actuelle.');const name=String(data.name||'').trim().slice(0,20);need(name,'Choisissez un nom.');let r;if(event==='create'){need(rooms.size<300,'Le serveur est complet.');let code;do{code=randomBytes(3).toString('hex').slice(0,5).toUpperCase();}while(io.roomCodeTaken?.(code) ?? rooms.has(code));r=createRoom(code);rooms.set(code,r);}else{r=rooms.get(String(data.code||'').trim().toUpperCase());need(r&&r.phase==='waiting','Salle introuvable ou partie déjà commencée.');need(r.players.length<12,'Salle complète (12 joueurs).');need(!r.players.some(p=>p.name.toLowerCase()===name.toLowerCase()),'Ce nom est déjà pris.');}const p=addPlayer(r,name);p.skin=normalizeSkin(data.skin);p.socketId=s.id;session={code:r.code,id:p.id};sessions.set(p.token,session);r.revision++;s.emit('session',p.token);publish(r);return;}
 need(ctx,'Rejoignez une salle.');const {r,p}=ctx;if(event==='skin'){changeSkin(r,p,data.skin);publish(r);return;}if(event==='sync'){publish(r);return;}need(revision===r.revision,'La table a changé. Réessayez avec son nouvel état.');
 if(event==='leave'){sessions.delete(p.token);r.players=r.players.filter(q=>q!==p);session=null;s.emit('left');if(r.phase==='playing')finish(r,null,p.name+' a quitté : mission interrompue.');if(r.hostId===p.id)r.hostId=r.players.find(p=>p.connected)?.id||r.players[0]?.id||null;r.revision++;if(!r.players.length)rooms.delete(r.code);else publish(r);return;}
 if(event==='remove'){need(p.id===r.hostId,'Action réservée à l’hôte.');const q=r.players.find(q=>q.id===data.id);need(q&&q.id!==p.id,'Choisissez un autre joueur.');sessions.delete(q.token);ns.to(q.socketId).emit('left');q.socketId=null;q.connected=false;r.players=r.players.filter(p=>p!==q);if(r.phase==='playing')finish(r,null,q.name+' a été retiré : manche interrompue. Relancez depuis cette salle.');}else command(r,p,event,data);r.revision++;publish(r);
 }catch(e){s.emit('errorMessage',e.message);const ctx=context();if(ctx)s.emit('state',snapshot(ctx.r,ctx.p));}});
 s.on('presence',away=>{const ctx=context();if(ctx)departures.presence(ctx,away);});s.on('disconnect',()=>{const ctx=context();if(ctx)departures.disconnect(ctx);});
 });
 const timer=setInterval(()=>{for(const r of rooms.values()){if(r.players.some(p=>p.connected))r.emptySince=null;else if(!r.emptySince)r.emptySince=Date.now();else if(Date.now()-r.emptySince>3600000){r.players.forEach(p=>sessions.delete(p.token));rooms.delete(r.code);}}},60000);timer.unref();io.httpServer?.on('close',()=>clearInterval(timer));return {rooms,sessions};
}
module.exports={createRoom,addPlayer,start,command,snapshot,remaining,makeDuoKey,attachCodenames,WORDS};
