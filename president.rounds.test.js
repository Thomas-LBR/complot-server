const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {io}=require('socket.io-client');
const {createGameServer}=require('./server');
const {createRoom,addPlayer,command,snapshot,advanceAbsent}=require('./president');

function setup(n){
  const room=createRoom('ROUND');
  for(let i=0;i<n;i++)addPlayer(room,'P'+i).ready=true;
  command(room,room.players[0],'start');
  return room;
}
function finishInOrder(room,start=0){
  const n=room.players.length;
  room.players.forEach((p,i)=>{p.hand=[{id:i,rank:i%12,suit:0}];});
  room.current=room.players[start].id;
  for(let i=0;room.phase==='playing';i++){
    assert.ok(i<n);
    const p=room.players.find(p=>p.id===room.current);
    command(room,p,'play',{cards:[p.hand[0].id]});
  }
}
const allCards=room=>room.players.flatMap(p=>p.hand.map(c=>c.id)).sort((a,b)=>a-b);
const byValue=(a,b)=>a.rank-b.rank||a.suit-b.suit;
function choose(room,pair,ids){
  const player=room.players.find(p=>p.id===pair.highId);
  command(room,player,'confirmExchange',{exchangeId:room.exchange.id,cards:ids});
}

for(const n of [2,3,4,8]){
  test(n+' joueurs : titres uniques, première manche et échanges libres',()=>{
    const r=setup(n);
    const host=r.players[0];
    assert.equal(r.stage,'play');
    assert.equal(r.exchange,null);
    assert.equal(r.round,1);
    assert.equal(r.current,r.players[1].id);
    assert.equal(r.players.every(p=>p.hand.length===Math.floor(52/n)),true);
    assert.ok(snapshot(r,host).room.players.every(p=>p.title===null));
    finishInOrder(r);
    const ranking=[...r.order];
    assert.equal(r.players[0].wins,1);
    assert.equal(r.roundHistory.length,1);
    assert.equal(r.roundHistory[0].ranking.at(-1).title,'Trou du cul');
    assert.throws(()=>command(r,r.players[1],'nextRound'),/hôte/);
    command(r,host,'nextRound');
    assert.equal(r.round,2);
    assert.equal(r.stage,'exchange');
    assert.equal(r.current,null);
    assert.equal(r.exchange.pairs.length,n>=4?2:1);
    const titles=snapshot(r,host).room.players.map(p=>p.title);
    assert.equal(titles[0],'Président');
    assert.equal(titles.at(-1),'Trou du cul');
    assert.equal(titles[1],n>=4?'Vice-président':n===2?'Trou du cul':'Neutre');
    if(n>=4)assert.equal(titles.at(-2),'Vice-trou du cul');
    assert.ok(!titles.includes('Secrétaire'));
    const before=allCards(r);
    const initial=r.players.map(p=>[...p.hand]);
    const pairs=[...r.exchange.pairs];
    const exchangeId=r.exchange.id;
    const selections=pairs.map(pair=>{
      const higher=r.players.find(p=>p.id===pair.highId),lower=r.players.find(p=>p.id===pair.lowId);
      const best=[...lower.hand].sort(byValue).slice(-pair.count).map(c=>c.id);
      assert.deepEqual(pair.automaticIds,best);
      assert.deepEqual(snapshot(r,lower).exchangeView.cardIds,best);
      assert.equal(snapshot(r,higher).exchangeView.cardIds.length,0);
      // Choose the highest cards, proving that selection is free.
      const ids=higher.hand.slice(-pair.count).map(c=>c.id);
      assert.throws(()=>choose(r,pair,ids.slice(0,-1)),/exactement/);
      assert.throws(()=>choose(r,pair,best),/main initiale/);
      if(pair.count>1)assert.throws(()=>choose(r,pair,[ids[0],ids[0]]),/exactement/);
      assert.throws(()=>command(r,lower,'confirmExchange',{exchangeId,cards:best}),/modifier/);
      assert.throws(()=>command(r,higher,'play',{cards:ids}),/échanges/);
      assert.throws(()=>command(r,host,'nextRound'),/hôte/);
      return {pair,higher,lower,ids,best};
    });
    selections.forEach(({pair,higher,ids},index)=>{
      choose(r,pair,ids);
      if(index<selections.length-1){
        assert.deepEqual(r.players.map(p=>p.hand),initial);
        assert.throws(()=>choose(r,pair,ids),/modifier/);
        assert.equal(snapshot(r,higher).exchangeView.confirmed,true);
        const shared=snapshot(r,r.players.at(-1)).room.exchange;
        assert.ok(!shared.pairs.some(p=>p.automaticIds||p.selectedIds));
      }
    });
    assert.equal(r.stage,'play');
    assert.equal(r.current,ranking.at(-1));
    assert.deepEqual(allCards(r),before);
    assert.equal(new Set(before).size,before.length);
    assert.ok(r.players.every((p,i)=>p.hand.length===initial[i].length));
    for(const {higher,lower,ids,best} of selections){
      assert.ok(best.every(id=>higher.hand.some(c=>c.id===id)));
      assert.ok(ids.every(id=>lower.hand.some(c=>c.id===id)));
      assert.deepEqual(snapshot(r,higher).exchangeResult.received.map(c=>c.id),best);
      assert.ok(!snapshot(r,lower).room.players.some(p=>p.hand||p.exchangeResult));
    }
    assert.throws(()=>command(r,host,'confirmExchange',{exchangeId,cards:selections[0].ids}),/disponible/);
    finishInOrder(r,1);
    assert.equal(r.players[1].wins,1);
    assert.equal(r.roundHistory.length,2);
    assert.equal(snapshot(r,r.players[1]).room.players[1].title,'Président');
    command(r,host,'newGame');
    assert.equal(r.round,1);
    assert.equal(r.series,2);
    assert.equal(r.stage,'play');
    assert.equal(r.roundHistory.length,2);
    assert.ok(snapshot(r,host).room.players.every(p=>p.title===null&&p.wins===0));
  });
}

test('égalité de valeur dans les meilleures cartes, choix simultanés et absence temporaire',()=>{
  const r=setup(4);
  finishInOrder(r);
  command(r,r.players[0],'nextRound');
  const [main,vice]=r.exchange.pairs;
  // Force a tie among the best cards, retaining their unique identifiers.
  const low=r.players.find(p=>p.id===main.lowId);
  low.hand.slice(-3).forEach(c=>c.rank=12);
  low.hand.sort(byValue);
  // Rebuild the offer as if this tie had been dealt initially.
  main.automaticIds=low.hand.slice(-2).map(c=>c.id);
  const high=r.players.find(p=>p.id===main.highId), deputy=r.players.find(p=>p.id===vice.highId);
  const original=allCards(r);
  choose(r,vice,[deputy.hand.at(-1).id]);
  assert.equal(advanceAbsent(r,()=>false),false);
  assert.equal(r.stage,'exchange');
  assert.equal(advanceAbsent(r,p=>p.id===high.id),true);
  assert.equal(r.stage,'play');
  assert.deepEqual(allCards(r),original);
  assert.ok(main.automaticIds.every(id=>high.hand.some(c=>c.id===id)));
});

test('enchaînement de plusieurs manches avec titres et victoires mis à jour',()=>{
  const r=setup(5);
  for(let i=0;i<5;i++){
    finishInOrder(r,i);
    assert.equal(r.roundHistory.length,i+1);
    assert.equal(r.players[i].wins,1);
    if(i===4)break;
    command(r,r.players[0],'nextRound');
    const pairs=[...r.exchange.pairs];
    for(const pair of pairs){
      const p=r.players.find(p=>p.id===pair.highId);
      choose(r,pair,p.hand.slice(0,pair.count).map(c=>c.id));
    }
    assert.equal(r.stage,'play');
    assert.equal(r.round,i+2);
  }
});

test('Socket.IO : reconnexion en échange, deux confirmations concurrentes, suite puis retour au salon', {timeout:12000}, async t=>{
  const app=createGameServer();
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await app.close();});
  const r=setup(4);
  finishInOrder(r);
  app.president.rooms.set(r.code,r);
  for(const p of r.players)app.president.sessions.set(p.token,{code:r.code,id:p.id});
  const url='http://127.0.0.1:'+app.server.address().port;
  async function connect(token,game='president'){
    const s=io(url+'/'+game,{forceNew:true,transports:['websocket'],autoConnect:false,auth:{token}});
    clients.push(s);
    const initial=once(s,'state');
    s.connect();
    return {s,state:(await initial)[0]};
  }
  const sockets=[];
  for(const p of r.players)sockets.push((await connect(p.token)).s);
  function newer(s,rev){
    return new Promise(resolve=>{
      function receive(state){
        if(state.room.revision>rev){s.off('state',receive);resolve(state);}
      }
      s.on('state',receive);
    });
  }
  const rev=r.revision;
  const opening=sockets.map(s=>newer(s,rev));
  sockets[0].emit('command',{event:'nextRound',data:{},revision:rev});
  const opened=await Promise.all(opening);
  assert.ok(opened.every(s=>s.room.stage==='exchange'));
  sockets[1].disconnect();
  const restored=await connect(r.players[1].token);
  sockets[1]=restored.s;
  assert.equal(restored.state.exchangeView.role,'choose');
  assert.equal(restored.state.exchangeView.confirmed,false);
  const exchangeRev=r.revision,exchangeId=r.exchange.id;
  await new Promise(resolve=>setTimeout(resolve,80));
  const sent=sockets.map(s=>newer(s,exchangeRev+1));
  for(let i=0;i<2;i++){
    const p=r.players[i];
    sockets[i].emit('command',{event:'confirmExchange',data:{exchangeId,cards:p.hand.slice(-2+i).map(c=>c.id)},revision:exchangeRev});
  }
  const completed=await Promise.all(sent);
  assert.ok(completed.every(s=>s.room.stage==='play'&&s.room.current===r.players[3].id));
  assert.equal(r.revision,exchangeRev+2);
  sockets[2].disconnect();
  const inGame=await connect(r.players[2].token);
  assert.equal(inGame.state.room.stage,'play');
  assert.equal(inGame.state.hand.length,13);
  finishInOrder(r,1);
  const moved=once(sockets[0],'roomMoved');
  assert.deepEqual(await sockets[0].timeout(1000).emitWithAck('switchGame',{game:'salon',code:r.code}),{ok:true});
  const salon=await connect((await moved)[0].token,'salon');
  const back=once(salon.s,'roomMoved');
  assert.deepEqual(await salon.s.timeout(1000).emitWithAck('switchGame',{game:'president',code:r.code}),{ok:true});
  const next=await connect((await back)[0].token);
  assert.equal(next.state.room.roundHistory.length,2);
  assert.equal(next.state.room.round,0);
  assert.equal(next.state.room.series,2);
});
