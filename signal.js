const {randomInt,randomUUID,randomBytes}=require('node:crypto');
const {normalizeSkin}=require('./skins');
const {present}=require('./room-disconnect');
const {attachSecretGame}=require('./secret-room');
const clock=require('./match-clock');
const check=(ok,message)=>{if(!ok)throw Error(message)};
function shuffle(a){
  for(let i=a.length-1;i>0;i--){
    const j=randomInt(i+1);
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
function createRoom(code){
  return {code,players:[],hostId:null,revision:0,phase:'waiting',stage:null,seconds:0,
    round:0,found:0,cuts:0,current:null,deadline:null,last:null,winner:null,reason:'',history:[]};
}
function addPlayer(r,name){
  check(r.players.length<8,'Huit agents maximum.');
  const p={id:randomUUID(),token:randomBytes(24).toString('hex'),name,ready:false,connected:true,hand:[],team:null};
  r.players.push(p);
  r.hostId ||= p.id;
  return p;
}
function log(r,text){
  r.history.push(clock.record(r,{id:r.history.length+1,text}));
}
function enter(r,stage,ms){
  r.stage=stage;
  r.deadline=ms?Date.now()+ms:null;
}
function deal(r,deck){
  shuffle(deck);
  r.round++;
  r.last=null;
  r.cuts=0;
  for(const p of r.players)p.hand=deck.splice(0,6-r.round);
  log(r,'Manche '+r.round+' · '+(6-r.round)+' lignes par agent.');
  enter(r,'deal',850);
}
function start(r){
  const n=r.players.length;
  check(n>=4&&n<=8&&r.players.every(p=>p.ready&&present(p)),'Il faut 4 à 8 agents prêts et connectés.');
  const teams=shuffle([...Array(n<6?3:n===6?4:5).fill('Vega'),...Array(n<7?2:3).fill('Spectre')]);
  r.players.forEach(p=>p.team=teams.pop());
  r.phase='playing';
  clock.begin(r);
  r.current=r.players[randomInt(n)].id;
  log(r,'Signal Zéro · agents infiltrés.');
  deal(r,[...Array(n).fill('relay'),'alarm',...Array(4*n-1).fill('empty')]);
  enter(r,'roles',4200);
}
function turn(r){
  enter(r,'turn',r.seconds*1000);
  log(r,r.players.find(p=>p.id===r.current).name+' prend la pince.');
}
function cut(r,p,target,index,auto=false){
  check(r.stage==='turn'&&p.id===r.current,'Attends ton tour.');
  const q=r.players.find(v=>v.id===target);
  check(q&&q!==p&&Number.isInteger(index)&&index>=0&&index<q.hand.length,'Choisis une ligne adverse disponible.');
  const [kind]=q.hand.splice(index,1);
  r.cuts++;
  if(kind==='relay')r.found++;
  r.last={actor:p.id,target,index,kind,at:Date.now()};
  r.current=q.id;
  const label={empty:'ligne neutre',relay:'relais activé',alarm:'alarme déclenchée'}[kind];
  log(r,p.name+(auto?' (auto)':'')+' → '+q.name+' · ligne '+(index+1)+' · '+label+'.');
  const n=r.players.length;
  if(kind==='alarm'||r.found===n||(r.round===4&&r.cuts===n)){
    r.winner=r.found===n?'Vega':'Spectre';
    r.reason=kind==='alarm'?'Alarme déclenchée':r.found===n?'Tous les relais sont actifs':'Quatre manches écoulées';
  }
  enter(r,'reveal',r.winner?1900:1350);
}
function automatic(r){
  const p=r.players.find(v=>v.id===r.current);
  const choices=r.players.filter(q=>q!==p&&q.hand.length);
  const q=choices[randomInt(choices.length)];
  cut(r,p,q.id,randomInt(q.hand.length),true);
}
function finish(r,winner,reason){
  r.phase='finished';
  r.current=null;
  r.winner=winner;
  r.reason=reason||'Mission interrompue';
  enter(r,'end',0);
  log(r,(winner?'Victoire de '+winner+' · ':'')+r.reason);
}
function expire(r,now=Date.now()){
  if(r.phase!=='playing'||!r.deadline||now<r.deadline)return false;
  switch(r.stage){
    case 'roles':enter(r,'deal',850);break;
    case 'deal':turn(r);break;
    case 'turn':automatic(r);break;
    case 'reveal':
      if(r.winner)finish(r,r.winner,r.reason);
      else if(r.cuts===r.players.length)enter(r,'collect',650);
      else turn(r);
      break;
    case 'collect':deal(r,r.players.flatMap(p=>p.hand));break;
    default:return false;
  }
  r.revision++;
  return true;
}
function command(r,p,event,data={}){
  if(event==='cut'){
    check(r.phase==='playing','Mission inactive.');
    return cut(r,p,data.target,data.index);
  }
  if(event==='ready'){
    check(r.phase==='waiting','Mission lancée.');
    if(data.readyAt!==undefined)check(acceptRevision(r,event,data,data.readyAt)&&data.readyAt>=(p.readySince??0),'Confirme à nouveau.');
    p.readySince=r.revision+1;
    p.ready=!p.ready;
    return;
  }
  check(p.id===r.hostId,'Action réservée à l’hôte.');
  if(event==='rematch'){
    check(r.phase==='finished','Mission en cours.');
    const {players,hostId,revision,seconds}=r;
    Object.assign(r,createRoom(r.code),{players,hostId,revision,seconds});
    players.forEach(q=>Object.assign(q,{readySince:revision+1,ready:false,hand:[],team:null}));
    return;
  }
  check(r.phase==='waiting','Mission déjà lancée.');
  if(event==='timer'){
    check([0,30,60,120,180].includes(data.seconds),'Durée invalide.');
    r.seconds=data.seconds;
    r.players.forEach(q=>{q.ready=false;q.readySince=r.revision+1;});
    return;
  }
  check(event==='start','Commande inconnue.');
  start(r);
}
function snapshot(r,p){
  const {code,phase,stage,revision,hostId,current,deadline,round,found,cuts,history,last,winner,reason,seconds}=r;
  // Only counts leave the server, including on resume. Never serialize the shuffled hand.
  const count=kind=>p.hand.filter(c=>c===kind).length;
  return {myId:p.id,team:p.team,relay:count('relay'),alarm:count('alarm'),empty:count('empty'),
    room:{code,phase,stage,revision,hostId,current,deadline,round,found,cuts,history,last,winner,reason,seconds,clock:clock.clock(r),
      players:r.players.map(q=>({id:q.id,name:q.name,skin:normalizeSkin(q.skin),connected:present(q),ready:q.ready,
        count:q.hand.length,...(phase==='finished'?{team:q.team}:{})}))}};
}
function advanceAbsent(r,away){
  if(r.phase!=='playing'||r.stage!=='turn'||!away(r.players.find(p=>p.id===r.current)))return false;
  automatic(r);
  r.revision++;
  return true;
}
// Independent confirmations may cross on the wire. Cuts always require an exact revision.
function acceptRevision(r,event,data,revision){
  return event==='ready'&&r.phase==='waiting'&&Number.isSafeInteger(revision)&&
    revision>=0&&revision<=r.revision&&data.readyAt===revision;
}
const attachSignal=(io,ms)=>attachSecretGame(io,ms,{namespace:'/signal',maxPlayers:8,acceptRevision,createRoom,addPlayer,finish,advanceAbsent,snapshot,command,expire});
module.exports={attachSignal,createRoom,addPlayer,command,snapshot,expire,advanceAbsent};
