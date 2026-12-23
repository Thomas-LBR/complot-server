const {randomInt,randomUUID,randomBytes}=require('node:crypto');
const {normalizeSkin}=require('./skins');
const {present}=require('./room-disconnect');
const {attachSecretGame}=require('./secret-room');
const clock=require('./match-clock');
const times={trick:2700,score:4800,show:6000,pass:1900,dog:3200,river:1150};
const need=(ok,msg='Action non autorisée.')=>{if(!ok)throw Error(msg)};
function shuffle(a){
 for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}
 return a;
}
const suits=['♠','♥','♦','♣'];
function deck(ranks){return suits.flatMap(s=>ranks.map(x=>s+x))}
function log(r,text){r.history.push(clock.record(r,{id:++r.seq,text}));if(r.history.length>120)r.history.shift()}
function stage(r,s,i=null,ms=times[s]){
 r.stage=s;r.active=i;r.current=r.players[i]?.id??null;
 const duration=ms??(i===null?0:r.options.seconds*1000);
 r.deadline=duration?Date.now()+duration:null;
}
function done(r,title){
 r.phase='finished';r.v.message=title;stage(r,'end');log(r,title);
}
function remove(hand,c){need(hand.includes(c));hand.splice(hand.indexOf(c),1)}
function round(r){
 r.round++;
 r.v={dealer:(r.v.dealer+1)%r.players.length,trick:[],message:''};
 r.players.forEach(p=>{p.hand=[];p.won=0;p.label=''});
 log(r,'Manche '+r.round);
}
function factory(id,min,max,defaults,game){
 function createRoom(code){return {code,players:[],phase:'waiting',revision:0,round:0,seq:0,history:[],options:{seconds:0,...defaults},v:{},deadline:null}}
 function addPlayer(r,name){
  need(r.players.length<max,'Table complète.');
  const p={id:randomUUID(),token:randomBytes(24).toString('hex'),name,ready:false,connected:true,score:0,hand:[]};
  r.players.push(p);r.hostId ||=p.id;return p;
 }
 function command(r,p,event,data={}){
  if(event==='rematch'){
   need(r.phase==='finished'&&p.id===r.hostId);
   const {players,hostId,revision,options,code}=r;
   for(const k of Object.keys(r))delete r[k];
   Object.assign(r,createRoom(code),{players,hostId,revision,options});
   for(const q of players)Object.assign(q,{ready:false,score:0,hand:[],since:revision+1});
   return;
  }
  if(r.phase==='waiting'){
   if(event==='ready'){
    if(data.readyAt!==undefined)need(Number.isInteger(data.readyAt)&&data.readyAt>=(p.since??0)&&data.readyAt<=r.revision);
    p.ready=!p.ready;p.since=r.revision+1;return;
   }
   need(p.id===r.hostId,'Action réservée à l’hôte.');
   if(event==='settings'){
    need(Object.hasOwn(r.options,data.key)&&typeof data.key==='string');
    if(data.key==='seconds')need([0,15,30,60,120,180].includes(data.value));
    else game.validate(r,data.key,data.value);
    r.options[data.key]=data.value;
    for(const q of r.players){q.ready=false;q.since=r.revision+1}
    return;
   }
   need(event==='start'&&r.players.length>=min&&r.players.every(q=>q.ready&&present(q)),'Vérifie les joueurs prêts.');
   game.setup?.(r);
   r.phase='playing';r.v.dealer=randomInt(r.players.length);clock.begin(r);game.deal(r);return;
  }
  need(r.phase==='playing'&&p.id===r.current&&event==='act','Ce n’est pas ton tour.');
  game.act(r,data);
 }
 function auto(r){game.act(r,game.auto(r));r.revision++;return true}
 function expire(r,now=Date.now()){
  if(r.phase!=='playing'||!r.deadline||now<r.deadline)return false;
  if(r.current)return auto(r);
  game.advance(r);r.revision++;return true;
 }
 function advanceAbsent(r,away){return r.phase==='playing'&&!!r.current&&away(r.players[r.active])&&auto(r)}
 function snapshot(r,p){
  const {code,revision,phase,stage,deadline,round,hostId,history,options,v,active}=r;
  return {myId:p.id,hand:[...p.hand],moves:r.current===p.id?game.moves(r):{},
   room:{code,revision,phase,stage,deadline,round,hostId,history,options,v,active,clock:clock.clock(r),
    players:r.players.map(q=>({id:q.id,name:q.name,skin:normalizeSkin(q.skin),connected:present(q),ready:q.ready,
     score:q.score,count:q.hand.length,won:q.won,label:q.label}))}};
 }
 const api={createRoom,addPlayer,command,snapshot,expire,advanceAbsent};
 api.attach=(io,ms)=>attachSecretGame(io,ms,{...api,namespace:'/'+id,maxPlayers:max,
  acceptRevision:(r,e,d,rev)=>e==='ready'&&r.phase==='waiting'&&Number.isInteger(rev)&&d.readyAt===rev,
  finish:(r,_,reason)=>done(r,reason||'Partie interrompue')});
 return api;
}
module.exports={factory,shuffle,need,stage,done,remove,round,deck,log,suits,times};
