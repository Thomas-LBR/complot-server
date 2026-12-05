const test=require('node:test'),assert=require('node:assert/strict');
const {createRoom,addPlayer,command,snapshot}=require('./shot');
function fixture(){
  const room=createRoom('LOCAL');
  for(const name of ['Alex','Charlie','Camille','Lou'])addPlayer(room,name).ready=true;
  command(room,room.players[0],'start',{});
  const reader=room.players.find(p=>p.id===room.reader);
  const others=room.players.filter(p=>p!==reader);
  return {room,reader,others};
}
test('only the reader then the consenting target can receive the actual question until unanimity',()=>{
  const {room,reader,others:[target,...rest]}=fixture();
  for(const p of room.players)assert.equal(JSON.stringify(snapshot(room,p)).includes(room.question),p===reader);
  assert.throws(()=>command(room,target,'pick',{id:reader.id}));
  assert.throws(()=>command(room,reader,'pick',{id:reader.id}));
  command(room,reader,'pick',{id:target.id});
  for (const drink of [true,false]) assert.throws(()=>command(room,reader,'vote',{drink}), /lecteur/);
  assert.equal(snapshot(room,reader).room.eligibleVoters,3);
  assert.equal(snapshot(room,reader).room.answers,0);
  assert.equal(snapshot(room,target).question,null);
  command(room,target,'vote',{drink:true});
  assert.equal(snapshot(room,target).question,room.question);
  for (const p of rest) assert.equal(snapshot(room,p).question,null);
  for (const p of rest) command(room,p,'vote',{drink:true});
  for(const p of room.players)assert.equal(snapshot(room,p).question,room.question);
});
test('passing keeps the card private and the next round clears permissions and rotates the reader',()=>{
  const {room,reader,others:[target,...rest]}=fixture();
  command(room,reader,'pick',{id:target.id});
  command(room,target,'vote',{drink:false});
  for(const p of rest)command(room,p,'vote',{drink:true});
  assert.equal(snapshot(room,target).question,null);
  assert.throws(()=>command(room,target,'vote',{drink:true}));
  const old=room.question;
  command(room,room.players[0],'next',{});
  assert.notEqual(room.reader,reader.id);assert.notEqual(room.question,old);
  assert.equal(snapshot(room,reader).question,null);assert.equal(room.target,null);
});

test('three sockets can join and confirm on the same revision without leaking the card',async()=>{
  const {createGameServer}=require('./server');
  const {io}=require('socket.io-client');
  const server=createGameServer(),clients=[];
  await new Promise(resolve=>server.server.listen(0,'127.0.0.1',resolve));
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function until(fn){for(let i=0;i<150;i++){if(fn())return;await delay(12);}throw Error('État attendu non reçu');}
  async function send(c,event,data={}){
    await delay(85);
    const prev=c.state;
    c.socket.emit('command',{event,data,revision:prev?.room.revision});
    await until(()=>c.state!==prev||c.error);
    assert.equal(c.error,undefined);
  }
  try{
    for(let i=0;i<3;i++){
      const socket=io('http://127.0.0.1:'+server.server.address().port+'/shot',{transports:['websocket']});
      const c={socket};clients.push(c);socket.on('state',s=>c.state=s);socket.on('errorMessage',e=>c.error=e);
      await until(()=>socket.connected);
      await send(c,i?'join':'create',{name:'Test '+i,code:clients[0].state?.room.code});
      await send(c,'ready');
    }
    await send(clients[0],'start');
    await until(()=>clients.every(c=>c.state.room.phase==='playing'));
    const reader=clients.find(c=>c.state.question),[target,witness]=clients.filter(c=>c!==reader);
    assert.equal(target.state.question,null);assert.equal(witness.state.question,null);
    await send(reader,'pick',{id:target.state.myId});
    await until(()=>clients.every(c=>c.state.room.stage==='choice'));
    await delay(100);
    for(const c of [target,witness])c.socket.emit('command',{event:'vote',revision:target.state.room.revision,data:{round:1,drink:true}});
    await until(()=>clients.every(c=>c.state.room.stage==='public'));
    assert(clients.every(c=>c.state.question===reader.state.question));
  }finally{clients.forEach(c=>c.socket.disconnect());await server.close();}
});
