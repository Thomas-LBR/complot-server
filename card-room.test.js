const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {io}=require('socket.io-client');
const {createGameServer}=require('./server');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
for(const game of ['belote','french','poker']){
 test(game+' · reconnexion, révision, horloge, confidentialité et revanche',{timeout:15000},async t=>{
  const app=createGameServer(),clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await app.close()});
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  const g=require('./'+game),r=g.createRoom('ROOM1');
  app[game].rooms.set(r.code,r);
  for(let i=0;i<4;i++){
   const p=g.addPlayer(r,'P'+i);
   app[game].sessions.set(p.token,{id:p.id,code:r.code});p.ready=true;
  }
  async function connect(p){
   const s=io('http://127.0.0.1:'+app.server.address().port+'/'+game,{autoConnect:false,forceNew:true,transports:['websocket'],auth:{token:p.token}});
   clients.push(s);
   const state=once(s,'state');s.connect();
   return {s,first:(await state)[0]};
  }
  const peers=new Map();
  for(const p of r.players)peers.set(p.id,(await connect(p)).s);
  const host=peers.get(r.hostId);
  r.options.seconds=60;
  const start=new Promise(resolve=>{
   const playing=s=>{if(s.room.phase==='playing'&&s.room.active!=null){host.off('state',playing);resolve()}};
   host.on('state',playing);
  });
  host.emit('command',{event:'start',revision:r.revision});await start;
  while(r.stage==='pass')await once(host,'state');
  const p=r.players[r.active],deadline=r.deadline;
  const left=once(host===peers.get(p.id)?peers.get(r.players.find(q=>q!==p).id):host,'state');
  peers.get(p.id).disconnect();await left;
  const {s,first}=await connect(p);
  assert.deepEqual(first.hand,p.hand);
  assert.equal(first.room.deadline,deadline);
  assert.ok(first.room.players.every(q=>!q.hand&&!q.token));
  for(const q of r.players)if(q!==p){
   assert.ok(!JSON.stringify(first.room).includes(q.token));
   for(const c of q.hand)assert.ok(!JSON.stringify(first.room).includes('"'+c+'"'));
  }
  const packet={event:'act',revision:r.revision,data:{choice:game==='poker'?'call':'Passer'}};
  const moved=once(s,'state');s.emit('command',packet);await moved;
  const after=r.revision;
  await delay(100);
  const rejected=once(s,'errorMessage');s.emit('command',packet);await rejected;
  assert.equal(r.revision,after);
  assert.equal(g.expire(r,r.deadline-1),false);
  assert.equal(g.expire(r,r.deadline),true);
  const ids=r.players.map(q=>q.id);
  r.phase='finished';
  g.command(r,r.players.find(q=>q.id===r.hostId),'rematch');
  assert.equal(r.code,'ROOM1');assert.equal(r.phase,'waiting');
  assert.deepEqual(r.players.map(q=>q.id),ids);
  assert.ok(r.players.every(q=>!q.score&&!q.hand.length&&!q.ready));
  assert.equal(r.deadline,null);
 });
}
