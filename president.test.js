const test = require('node:test');
const assert = require('node:assert/strict');
const {createRoom, addPlayer, command, snapshot} = require('./president');
const {createGameServer} = require('./server');
const {io} = require('socket.io-client');
const {once} = require('node:events');

function fixture(hands){
  const room=createRoom('RULE1');
  hands.forEach((values,index)=>{
    const p=addPlayer(room,'P'+index);
    p.hand=values.map((rank,i)=>({id:100*index+i,rank,suit:i%4}));
  });
  room.phase='playing';
  room.current=room.players[0].id;
  return room;
}
const turn=(room,index)=>assert.equal(room.current,room.players[index].id);
function play(room,index,rank,count=1,event='play'){
  const p=room.players[index];
  command(room,p,event,{cards:p.hand.filter(c=>c.rank===rank).slice(0,count).map(c=>c.id)});
}
const pass=(room,index)=>command(room,room.players[index],'pass');

test('égalité, obligation limitée au joueur suivant, passage forcé et retour dans le pli',()=>{
  const room=fixture([[1,5,8],[1,5,9],[3,12,10],[5,11]]);
  play(room,0,1); play(room,1,1);
  turn(room,2);
  assert.deepEqual(room.restriction,{playerId:room.players[2].id,rank:1,count:1});
  assert.throws(()=>play(room,2,3),/4 ou rien/);
  assert.throws(()=>play(room,2,12),/4 ou rien/);
  pass(room,2);
  assert.equal(room.action.kind,'skip');
  assert.equal(room.restriction,null);
  assert.equal(room.pile.run.length,2);
  assert.equal(room.passed.length,0);
  turn(room,3);
  play(room,3,5);
  turn(room,0); play(room,0,5);
  turn(room,1);
  assert.equal(room.restriction.rank,5);
  pass(room,1);
  turn(room,2);
  play(room,2,10);
  assert.equal(room.pile.run.length,1);
  assert.equal(room.skipped.length,0);
});

test('égalités successives puis carré et nouvelle entame',()=>{
  const r=fixture([[1,5],[1,6],[1,7],[1,8]]);
  for(let i=0;i<4;i++) play(r,i,1);
  assert.equal(r.cut.kind,'square');
  assert.equal(r.cut.cards.length,4);
  turn(r,3);
  assert.equal(r.pile,null);
  assert.equal(r.restriction,null);
  play(r,3,8);
  assert.equal(r.order[0],r.players[3].id);
});

test('un brelan ne peut pas être coupé avec la quatrième carte, même à son tour',()=>{
  const r=fixture([[2,2,2,5],[2,6,6,6],[9,9,9,10],[11]]);
  play(r,0,2,3);
  const handBefore=[...r.players[1].hand];
  assert.throws(()=>play(r,1,2,1,'cut'),/brelan/);
  assert.throws(()=>play(r,1,2,1),/même nombre/);
  assert.deepEqual(r.players[1].hand,handBefore);
  assert.equal(r.pile.cards.length,3);
  turn(r,1);
  play(r,1,6,3);
  assert.equal(r.pile.cards[0].rank,6);
  assert.equal(r.pile.cards.length,3);
  turn(r,2);
  const offTurn=fixture([[2,2,2,5],[6,6,6],[2,9],[11]]);
  play(offTurn,0,2,3);
  assert.throws(()=>play(offTurn,2,2,1,'cut'),/brelan/);
  assert.equal(offTurn.players[2].hand.length,2);
  turn(offTurn,1);
});

test('trois cartes seules successives permettent toujours une coupe hors tour',()=>{
  const r=fixture([[2,7],[2,8],[2,9],[2,10]]);
  play(r,0,2); play(r,1,2); play(r,2,2);
  assert.equal(r.pile.cards.length,1);
  assert.equal(r.pile.run.length,3);
  play(r,3,2,1,'cut');
  assert.equal(r.cut.kind,'square');
  assert.equal(r.pile,null);
  turn(r,3);
});

test('paires égales, carré immédiat et coupe après passage forcé',()=>{
  const r=fixture([[4,4,0],[6,6,0],[6,6,0],[3,0]]);
  play(r,0,4,2); play(r,1,6,2); play(r,2,6,2);
  assert.equal(r.pile,null);
  turn(r,2);
  const s=fixture([[1,8],[1,8],[2,8],[1,1,8]]);
  play(s,0,1); play(s,1,1); pass(s,2);
  play(s,3,1,2,'cut');
  assert.equal(s.cut.cards.length,4);
  assert.equal(s.skipped.length,0);
  turn(s,3);
});

test('le passage forcé ne bloque pas une fin de pli et le passage classique est conservé',()=>{
  const r=fixture([[1,7],[1,8],[4,9],[5,10]]);
  play(r,0,1); play(r,1,1); pass(r,2); pass(r,3); pass(r,0);
  assert.equal(r.pile,null);
  turn(r,1);
  assert.deepEqual(r.passed,[]);
  assert.deepEqual(r.skipped,[]);
});

test('la dernière carte ordinaire ferme le pli, y compris sur une égalité',()=>{
  const r=fixture([[1,6],[1],[0,3],[4,5]]);
  play(r,0,1);
  play(r,1,1);
  assert.equal(r.pile,null);
  assert.equal(r.restriction,null);
  assert.equal(r.action.kind,'finish');
  assert.deepEqual(r.order,[r.players[1].id]);
  turn(r,2);
  // The next player can open with a lower value or another combination.
  play(r,2,0);
  assert.equal(r.pile.cards[0].rank,0);
});

for(const n of [1,2,3,4]){
  test('terminer avec '+n+' deux place le joueur dernier et libère la table',()=>{
    const r=fixture([[...Array(n).fill(12)],[3],[5],[6]]);
    play(r,0,12,n);
    assert.equal(r.pile,null);
    assert.deepEqual(r.penalized,[r.players[0].id]);
    assert.deepEqual(r.order,[]);
    assert.equal(r.action.text.includes('pénalité'),true);
    assert.deepEqual(snapshot(r,r.players[1]).room.penalized,[r.players[0].id]);
    turn(r,1);
    play(r,1,3);
    turn(r,2);
    play(r,2,5);
    assert.equal(r.phase,'finished');
    assert.deepEqual(r.order,[r.players[1].id,r.players[2].id,r.players[3].id,r.players[0].id]);
  });
}

test('plusieurs pénalités restent aux dernières places, le premier fautif étant dernier',()=>{
  const r=fixture([[12],[12],[3],[5]]);
  play(r,0,12);play(r,1,12);
  play(r,2,3);
  assert.equal(r.phase,'finished');
  assert.deepEqual(r.order,[r.players[2].id,r.players[3].id,r.players[1].id,r.players[0].id]);
  const host=r.players[0];
  command(r,host,'rematch');
  for(const p of r.players)command(r,p,'ready');
  command(r,host,'start');
  assert.equal(r.phase,'playing');
  assert.deepEqual(r.penalized,[]);
  assert.deepEqual(r.order,[]);
  assert.ok(r.players.every(p=>p.hand.length===13));
});

for(const n of [1,2,3]){
  test('coupe avec '+n+' deux, taille de combinaison validée',()=>{
    const r=fixture([[...Array(n).fill(1),5],[...Array(n).fill(12),6],[7,10],[9,11]]);
    play(r,0,1,n);
    if(n>1)assert.throws(()=>play(r,1,12,1),/même nombre/);
    play(r,1,12,n);
    assert.equal(r.cut.kind,'two');
    assert.equal(r.pile,null);
    turn(r,1);
    assert.equal(r.restriction,null);
    play(r,1,6);
  });
}

test('carré direct, dernier joueur classé, et cartes non rejouables',()=>{
  const r=fixture([[3,3,3,3],[4],[5],[6]]);
  play(r,0,3,4);
  assert.equal(r.pile,null);
  turn(r,1);
  assert.throws(()=>command(r,r.players[0],'cut',{cards:[0,1,2,3]}));
  play(r,1,4); play(r,2,5);
  assert.equal(r.phase,'finished');
  assert.deepEqual(r.order,r.players.map(p=>p.id));
});

test('reconnexion, restriction synchronisée, coupe concurrente et retour au salon', {timeout:10000}, async t=>{
  const app=createGameServer();
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await app.close();});
  const r=fixture([[1,6],[1,8],[12,9],[1,1,10]]);
  app.president.rooms.set(r.code,r);
  for(const p of r.players)app.president.sessions.set(p.token,{code:r.code,id:p.id});
  async function connect(p){
    const s=io('http://127.0.0.1:'+app.server.address().port+'/president',{
      forceNew:true,transports:['websocket'],autoConnect:false,auth:{token:p.token},
    });
    clients.push(s);
    const initial=once(s,'state');
    s.connect();
    return {s,state:(await initial)[0]};
  }
  const sockets=[];
  for(const p of r.players)sockets.push((await connect(p)).s);
  function newer(s,rev){
    return new Promise(resolve=>{
      function receive(state){
        if(state.room.revision>rev){s.off('state',receive);resolve(state);}
      }
      s.on('state',receive);
    });
  }
  async function action(index,event,cards){
    const rev=r.revision;
    const updates=sockets.map(s=>newer(s,rev));
    sockets[index].emit('command',{event,data:{cards},revision:rev});
    return Promise.all(updates);
  }
  await action(0,'play',[0]);
  const states=await action(1,'play',[100]);
  assert.ok(states.every(s=>s.room.restriction.playerId===r.players[2].id));
  const token=r.players[2].token;
  sockets[2].disconnect();
  const restored=await connect(r.players[2]);
  sockets[2]=restored.s;
  assert.equal(restored.state.room.restriction.playerId,r.players[2].id);
  assert.equal(restored.state.hand[0].rank,12);
  assert.ok(!restored.state.room.players.some(p=>p.hand||p.token));
  const rev=r.revision;
  const updates=sockets.map(s=>newer(s,rev));
  const stale=once(sockets[0],'errorMessage');
  sockets[3].emit('command',{event:'cut',data:{cards:[300,301]},revision:rev});
  await Promise.all(updates);
  await new Promise(resolve=>setTimeout(resolve,80));
  sockets[0].emit('command',{event:'cut',data:{cards:[300,301]},revision:rev});
  assert.match((await stale)[0],/changé/);
  assert.equal(r.revision,rev+1);
  assert.equal(r.pile,null);
  assert.equal(r.restriction,null);
  assert.equal(snapshot(r,r.players[3]).hand.length,1);
  r.phase='finished';
  const moved=once(sockets[0],'roomMoved');
  const result=await sockets[0].timeout(1000).emitWithAck('switchGame',{game:'salon',code:r.code});
  assert.equal(result.ok,true);
  assert.equal((await moved)[0].code,r.code);
});

test('deux actions envoyées sur la même révision : une seule est appliquée', {timeout:6000}, async t=>{
  const app=createGameServer();
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await app.close();});
  const r=fixture([[1,6],[12,8],[1,1,1,9],[10,11]]);
  play(r,0,1);
  app.president.rooms.set(r.code,r);
  for(const p of r.players)app.president.sessions.set(p.token,{code:r.code,id:p.id});
  async function connect(p){
    const s=io('http://127.0.0.1:'+app.server.address().port+'/president',{
      forceNew:true,transports:['websocket'],autoConnect:false,auth:{token:p.token},
    });
    clients.push(s);
    const initial=once(s,'state');
    s.connect();
    await initial;
    return s;
  }
  const regular=await connect(r.players[1]);
  const cutter=await connect(r.players[2]);
  const rev=r.revision;
  const error=Promise.race([once(regular,'errorMessage'),once(cutter,'errorMessage')]);
  regular.emit('command',{event:'play',data:{cards:[100]},revision:rev});
  cutter.emit('command',{event:'cut',data:{cards:[200,201,202]},revision:rev});
  assert.match((await error)[0],/changé/);
  assert.equal(r.revision,rev+1);
  assert.equal(r.pile,null);
  if(r.cut.kind==='two'){
    assert.equal(r.current,r.players[1].id);
    assert.equal(r.players[1].hand.length,1);
    assert.equal(r.players[2].hand.length,4);
  }else{
    assert.equal(r.cut.kind,'square');
    assert.equal(r.current,r.players[2].id);
    assert.equal(r.players[1].hand.length,2);
    assert.equal(r.players[2].hand.length,1);
  }
});
