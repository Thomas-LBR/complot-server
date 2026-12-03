const test=require('node:test'),assert=require('node:assert/strict');
const {createGameServer}=require('./server'),{io}=require('socket.io-client');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<120;i++){if(fn())return;await delay(15)}throw Error('timeout')}
for(const name of ['complot','bang','timebomb','chateau','codenames','undercover'])test(name+': skins are public, owned, validated and retained on reconnect',async()=>{
 const g=createGameServer();await new Promise(r=>g.server.listen(0,'127.0.0.1',r));const classic=name==='complot',base='http://127.0.0.1:'+g.server.address().port+(classic?'':'/'+name),clients=[];
 const skin={avatar:'fox',color:'gold'},other={avatar:'wizard',color:'blue'};
 function connect(token){const c={socket:io(base,{transports:['websocket'],auth:classic?{sessionToken:token}:{token}}),state:null,error:null,token};clients.push(c);c.socket.on(classic?'gameState':'state',s=>c.state=s);c.socket.on('errorMessage',e=>c.error=e);c.socket.on('session',v=>c.token=classic?v.token:v);return c}
 async function send(c,event,data={}){await delay(100);c.error=null;const old=c.state;c.socket.emit(classic?event:'command',classic?data:{event,data,revision:c.state?.room.revision});await until(()=>c.state!==old||c.error)}
 try{
 const host=connect();await until(()=>host.socket.connected);await send(host,classic?'createRoom':'create',{name:'Host',username:'Host',skin});assert.deepEqual(host.state.room.players[0].skin,skin);
 const guest=connect();await until(()=>guest.socket.connected);await send(guest,classic?'joinRoom':'join',{name:'Guest',username:'Guest',code:host.state.room.code,roomCode:host.state.room.code,skin:other});await until(()=>host.state.room.players.length===2);assert.deepEqual(host.state.room.players[1].skin,other);
 const id=host.state.myId,guestId=guest.state.myId;await send(guest,classic?'setSkin':'skin',{id,skin:{avatar:'dragon',color:'coral'}});assert.deepEqual(guest.state.room.players.find(p=>p.id===id).skin,skin);assert.equal(host.state.room.players.find(p=>p.id===guestId).skin.avatar,'dragon');
 await send(guest,classic?'setSkin':'skin',{skin:{avatar:'../../bad',color:'red'}});assert(guest.error);assert.equal(guest.state.room.players.find(p=>p.id===guestId).skin.avatar,'dragon');
 const token=guest.token;guest.socket.disconnect();const resumed=connect(token);await until(()=>resumed.state);assert.equal(resumed.state.room.players.find(p=>p.id===guestId).skin.avatar,'dragon');
 const room=(classic?g.rooms:g[name].rooms).get(host.state.room.code);room.phase='playing';await send(resumed,classic?'setSkin':'skin',{skin});assert(resumed.error);assert.equal(room.players.find(p=>p.id===guestId).skin.avatar,'dragon');
 }finally{clients.forEach(c=>c.socket.disconnect());await g.close()}
});
