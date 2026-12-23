const test = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {setTimeout:wait} = require('node:timers/promises');
const {io} = require('socket.io-client');
const {createGameServer} = require('./server');
const {createRoom, addPlayer, command, snapshot, advanceAbsent, expire} = require('./tarot');

function lobby(n=4) {
  const r = createRoom('TAROT');
  for (const name of ['Alice','Bruno','Chloé','David'].slice(0,n)) command(r,addPlayer(r,name),'ready');
  return r;
}
const current = r => r.players.find(p => p.id === r.current);
const bid = (r,n) => command(r,current(r),'bid',{bid:n});
test('Les cinq donnes de référence, interdictions du donneur, cartes sur le front et retour à cinq', () => {
  const r = lobby();
  const examples = [
    [[1,2,2,1], [[9,11,4,10],[16,20,18,21],[2,3,8,6],[12,15,14,19],[7,22,1,5]], [14,14,14,13]],
    [[1,1,1,2], [[13,5,12,10],[2,9,8,1],[3,4,15,6],[22,17,21,19]], [14,14,14,12]],
    [[1,1,1,1], [[11,7,13,9],[5,1,4,2],[16,21,18,20]], [13,14,13,11]],
    [[1,1,0,1], [[3,6,10,8],[2,17,14,19]], [13,13,12,10]],
    [[0,0,1,1], [[12,4,22,17]], [13,13,12,9]],
  ];
  for (const [i,[bids,tricks,lives]] of examples.entries()) {
    if (!i) command(r,r.players[0],'start');
    assert.equal(r.stage,'bid');
    assert.equal(r.dealer,r.players[(i+3)%4].id);
    assert.equal(r.size,5-i);
    assert.equal(new Set(r.players.flatMap(p=>p.hand)).size,4*r.size);
    let lead=i%4;
    r.players.forEach(p => {p.hand=[];});
    for (const trick of tricks) {
      trick.forEach((card,j) => r.players[(lead+j)%4].hand.push(card));
      lead=(lead+trick.indexOf(Math.max(...trick)))%4;
    }
    bids.forEach((n,j) => {
      const me=current(r), view=snapshot(r,me);
      assert.equal(me,r.players[(i+j)%4]);
      if (j === 3 && [0,1,4].includes(i)) assert.throws(()=>bid(r,i===1?1:0),/total/);
      if (r.size===1) {
        assert.deepEqual(view.hand,[]);
        assert.deepEqual(view.room.players.map(p=>p.front),[12,4,22,17].map((v,k)=>j===k?null:v));
        assert.throws(()=>command(r,me,'reveal'));
      }
      bid(r,n);
    });
    for (const trick of tricks) {
      for (const card of trick) {
        const p=current(r);
        if (r.size===1) {
          assert.throws(()=>command(r,p,'play',{card,value:22}));
          command(r,p,'reveal');
          if (card!==22) continue;
          assert.deepEqual(snapshot(r,p).hand,[22]);
          assert.throws(()=>command(r,p,'reveal'));
        }
        command(r,p,'play',card===22 ? {card,value:22} : {card});
      }
      assert.equal(r.stage,'resolution');
      assert.deepEqual(r.trick.map(c=>c.card),trick);
      assert.equal(r.current,null);
      const winner=r.lastTrick.winner;
      const last=r.resolution.last;
      assert.equal(r.deadline-r.resolution.startedAt,last?4200:2800);
      assert.throws(()=>command(r,r.players[0],'nextDeal'));
      assert.throws(()=>command(r,r.players[0],'play',{card:1}));
      assert.equal(expire(r,r.deadline-1),false);
      assert.equal(expire(r,r.deadline),true);
      assert.equal(expire(r,Infinity),false);
      if(!last)assert.equal(r.current,winner);
    }
    assert.equal(r.results.length,i+1);
    assert.equal(r.stage,'bid');
    assert.deepEqual(r.players.map(p=>p.lives),lives);
  }
  assert.throws(()=>command(r,r.players[0],'nextDeal'));
  assert.equal(r.size,5);
  assert.equal(r.dealer,r.players[0].id);
});
test('Accès, tour, annonces et cartes invalides, confidentialité des mains',()=>{
  const r=lobby(), [a,b]=r.players;
  assert.throws(()=>addPlayer(r,'Paul'));
  assert.throws(()=>command(r,b,'start'));
  command(r,b,'ready');
  assert.throws(()=>command(r,a,'start'));
  command(r,b,'ready');
  command(r,a,'start');
  assert.throws(()=>command(r,a,'nextDeal'));
  assert.throws(()=>command(r,b,'bid',{bid:0}));
  for (const n of [-1,6,1.5,'1',null]) assert.throws(()=>bid(r,n));
  for (const n of [5,1,0,5]) bid(r,n);
  const view=snapshot(r,a);
  assert.deepEqual(view.hand,a.hand);
  for (const p of view.room.players) {
    assert.equal(p.front,null);
    assert.ok(!('hand' in p || 'token' in p));
  }
  assert.throws(()=>bid(r,1));
  assert.throws(()=>command(r,a,'play',{card:b.hand[0]}));
  assert.throws(()=>command(r,a,'play',{card:a.hand[0],value:9}));
  command(r,a,'play',{card:a.hand[0]});
  assert.throws(()=>command(r,a,'play',{card:a.hand[0]}));
});
test('Excuse basse, perte plafonnée à zéro, décompte simultané, victoire partagée et revanche',()=>{
  const r=lobby(3), [a,b,c]=r.players;
  command(r,a,'start');
  a.hand=[22,3,4,5,6]; b.hand=[1,7,8,9,10]; c.hand=[2,11,12,13,14];
  b.lives=1;
  for (const n of [0,4,5]) bid(r,n);
  for (const value of [undefined,1,'0',23]) assert.throws(()=>command(r,a,'play',{card:22,value}));
  command(r,a,'play',{card:22,value:0});
  command(r,b,'play',{card:1});
  command(r,c,'play',{card:2});
  while (r.phase==='playing') {
    if(r.stage==='resolution'){expire(r,r.deadline);continue;}
    const p=current(r);
    command(r,p,'play',{card:p.hand[0]});
  }
  assert.equal(r.phase,'finished');
  assert.deepEqual(r.players.map(p=>p.lives),[14,0,14]);
  assert.deepEqual(r.winners,[a.id,c.id]);
  assert.throws(()=>command(r,b,'rematch'));
  assert.throws(()=>command(r,a,'nextDeal'));
  command(r,a,'rematch');
  assert.equal(r.phase,'waiting');
  assert.ok(r.players.every(p=>p.lives===14 && !p.ready));
});
for (const n of [2,3,4]) test('Partie complète et remplacement des absents à '+n,()=>{
  const r=lobby(n), a=r.players[0];
  command(r,a,'start');
  for(let i=0;i<1500 && r.phase==='playing';i++){
    if(r.stage==='resolution'){
      if(r.resolution.last)
      assert.equal(r.players.reduce((sum,p)=>sum+p.won,0),r.size);
      assert.throws(()=>command(r,r.players[1],'nextDeal'));
      assert.ok(expire(r,r.deadline));
    } else assert.equal(advanceAbsent(r,()=>true),true);
  }
  assert.equal(r.phase,'finished');
  assert.ok(r.winners.length>0);
});
test('Socket.IO · salon, partie, révision obsolète, reconnexion à une carte et retour', {timeout:12000}, async t=>{
  const app=createGameServer(), clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await app.close();});
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  async function open(game='salon',token) {
    const s=io('http://127.0.0.1:'+app.server.address().port+'/'+game,{transports:['websocket'],auth:{token},autoConnect:false,forceNew:true});
    clients.push(s);
    const ready=once(s,token?'state':'connect');
    s.connect();
    [s.first]=await ready;
    return s;
  }
  async function act(s,event,data,revision,expected='state'){
    await wait(85);
    const reply=once(s,expected);
    s.emit('command',{event,data,revision});
    return (await reply)[0];
  }
  const h=await open(), g=await open();
  const {room:{code}}=await act(h,'create',{name:'Alice'});
  await act(g,'join',{code,name:'Bob'});
  const moves=[once(h,'roomMoved'),once(g,'roomMoved')];
  assert.ok((await h.emitWithAck('switchGame',{game:'tarot',code})).ok);
  const [[host],[guest]]=await Promise.all(moves);
  const a=await open('tarot',host.token), b=await open('tarot',guest.token);
  const r=app.tarot.rooms.get(code);
  await act(a,'ready',{},r.revision);
  await act(b,'ready',{},r.revision);
  await act(a,'start',{},r.revision);
  const rev=r.revision;
  await act(a,'bid',{bid:0},rev);
  assert.match(await act(b,'bid',{bid:0},rev,'errorMessage'),/changé/);
  assert.equal(r.players[1].bid,null);
  r.round=4; r.stage='resolution';r.current=null;
  r.deadline=Date.now()-1;r.resolution={winner:r.players[0].id,last:true};
  await act(a,'sync',{},r.revision);
  b.disconnect();
  const back=await open('tarot',guest.token);
  assert.deepEqual(back.first.hand,[]);
  assert.equal(back.first.room.players[1].front,null);
  assert.equal(back.first.room.players[0].front,r.players[0].hand[0]);
  r.players.forEach(p=>{p.lives=1;});
  await act(back,'bid',{bid:0},r.revision);
  await act(a,'bid',{bid:0},r.revision);
  for (const socket of [back,a]) {
    const state=await act(socket,'reveal',{},r.revision);
    if(state.hand[0]===22) await act(socket,'play',{card:22,value:22},r.revision);
  }
  assert.equal(r.stage,'resolution');
  const end=r.deadline;
  const before=r.players.map(p=>p.lives);
  back.disconnect();
  const during=await open('tarot',guest.token);
  assert.equal(during.first.room.deadline,end);
  assert.equal(during.first.room.trick.length,2);
  assert.equal(during.first.room.results.length,1);
  assert.match(await act(during,'bid',{bid:0},r.revision,'errorMessage'),/ramassage/);
  const [final]=await once(during,'state');
  assert.equal(final.room.phase,'finished');
  assert.deepEqual(r.players.map(p=>p.lives),before);
  assert.equal(r.results.length,1);
  assert.ok((await a.emitWithAck('switchGame',{game:'salon',code})).ok);
  assert.deepEqual(app.salon.rooms.get(code).players.map(p=>p.name),['Alice','Bob']);
});
