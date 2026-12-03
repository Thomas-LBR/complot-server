const test=require('node:test'),assert=require('node:assert/strict');
const {createGameServer}=require('./server'),{io}=require('socket.io-client');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await delay(15)}throw Error('timeout')}
for(const name of ['complot','bang','timebomb','chateau','codenames','undercover'])test(name+': host removes connected player during play; revoked session cannot act',async()=>{
 const g=createGameServer();await new Promise(r=>g.server.listen(0,'127.0.0.1',r));const clients=[],base='http://127.0.0.1:'+g.server.address().port,classic=name==='complot';
 try{
 for(let i=0;i<4;i++){const c={socket:io(base+(classic?'':'/'+name),{transports:['websocket']}),state:null,left:false,error:null};clients.push(c);c.socket.on(classic?'gameState':'state',s=>c.state=s);c.socket.on(classic?'leftRoom':'left',()=>c.left=true);c.socket.on('errorMessage',e=>c.error=e);await until(()=>c.socket.connected);const event=i?'join':'create',data=classic?{username:'J'+i,roomCode:clients[0].state?.room.code}:{name:'J'+i,code:clients[0].state?.room.code};c.socket.emit(classic?(i?'joinRoom':'createRoom'):'command',classic?data:{event,data});await until(()=>c.state)}
 const host=clients[0],victim=clients[1],room=(classic?g.rooms:g[name].rooms).get(host.state.room.code);
 const send=async(c,event,data={})=>{await delay(90);c.error=null;const old=c.state;c.socket.emit(classic?event:'command',classic?data:{event,data,revision:c.state.room.revision});await until(()=>c.state!==old||c.error)};
 for(const c of clients){const p=room.players.find(p=>p.id===c.state.myId);if(!p.ready)await send(c,classic?'setReady':'ready')}
 await send(host,classic?'startGame':'start');assert.equal(room.phase,'playing');
 await send(clients[2],classic?'removeDisconnected':'remove',{id:victim.state.myId});assert(clients[2].error);assert(!victim.left);
 const id=victim.state.myId;await send(host,classic?'removeDisconnected':'remove',{id});await until(()=>victim.left);assert.equal(host.state.room.paused,false);
 assert(!room.players.some(p=>p.id===id&&p.connected));victim.error=null;victim.socket.emit(classic?'setReady':'command',classic?{}:{event:'sync'});await until(()=>victim.error);assert(victim.error);
 if(room.phase==='finished'){await send(host,['timebomb','chateau'].includes(name)?'lobby':'rematch');assert.equal(room.phase,'waiting');assert(!room.players.some(p=>p.id===id));}
 host.socket.disconnect();await until(()=>{const h=classic?room.host:room.hostId;return h!==host.state.myId});
 }finally{clients.forEach(c=>c.socket.disconnect());await g.close()}
});
test('Mr White never opens a description round',()=>{const u=require('./undercover');for(let i=0;i<200;i++){const r=u.createRoom('TEST');for(let j=0;j<7;j++)u.addPlayer(r,'J'+j).ready=true;r.settings={undercover:1,white:2,roles:[]};u.start(r,r.players[0]);assert.notEqual(r.players.find(p=>p.id===r.queue[0]).camp,'white');assert.equal(new Set(r.queue).size,7)}});
