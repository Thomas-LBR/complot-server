const test=require('node:test');
const assert=require('node:assert/strict');
const {createRoom,addPlayer,command,expire,snapshot,advanceAbsent}=require('./signal');
function setup(n){
  const r=createRoom('SIG01');
  for(let i=0;i<n;i++)addPlayer(r,'Agent'+i);
  r.players.forEach(p=>command(r,p,'ready'));
  command(r,r.players[0],'start');
  return r;
}
function tick(r){
  const at=r.deadline;
  assert.ok(at);
  assert.equal(expire(r,at-1),false);
  assert.ok(expire(r,at));
}
function choose(r,kind){
  const p=r.players.find(q=>q.id===r.current);
  const target=r.players.find(q=>q!==p&&q.hand.length);
  const source=r.players.find(q=>q.hand.includes(kind));
  const i=source.hand.indexOf(kind);
  [source.hand[i],target.hand[0]]=[target.hand[0],source.hand[i]];
  const data={target:target.id,index:0};
  command(r,p,'cut',data);
  assert.throws(()=>command(r,p,'cut',data));
  assert.equal(r.current,target.id);
  return target.id;
}
for(let n=4;n<=8;n++)test('Signal · '+n+' agents, confidentialité, quatre manches et revanche',()=>{
  const r=setup(n);
  const agents=r.players.filter(p=>p.team==='Spectre').length;
  assert.ok(({4:[1,2],5:[2],6:[2],7:[2,3],8:[3]})[n].includes(agents));
  const host=r.players[0];
  const pub=snapshot(r,host).room;
  for(const p of r.players){
    const s=snapshot(r,p);
    assert.deepEqual({...s.room,clock:null},{...pub,clock:null});
    assert.equal(s.team,p.team);
    assert.equal(s.relay,p.hand.filter(k=>k==='relay').length);
    assert.ok(!JSON.stringify(s.room).includes(p.token));
    assert.ok(!('hand' in s)&&!s.room.players.some(q=>'team' in q||'hand' in q));
  }
  tick(r);
  for(let m=1;m<=4;m++){
    const deck=r.players.flatMap(p=>p.hand);
    assert.equal(deck.filter(k=>k==='alarm').length,1);
    assert.equal(deck.filter(k=>k==='relay').length,n-r.found);
    assert.ok(r.players.every(p=>p.hand.length===6-m));
    tick(r);
    for(let i=0;i<n;i++){
      const target=choose(r,m===1&&i===0?'relay':'empty');
      tick(r);
      if(r.stage==='collect')tick(r);
      if(!r.winner)assert.equal(r.current,target);
    }
  }
  assert.equal(r.winner,'Spectre');
  assert.equal(r.phase,'finished');
  assert.ok(snapshot(r,host).room.players.every(q=>q.team));
  command(r,host,'rematch');
  assert.ok(!host.team&&!r.last&&!r.history.length&&!host.ready);
  r.players.forEach(p=>command(r,p,'ready'));
  command(r,host,'start');
  assert.equal(r.round,1);
});
test('Signal · alarme, dernier relais, cible et tour invalides',()=>{
  for(const kind of ['alarm','relay']){
    const r=setup(5);
    tick(r);tick(r);
    const p=r.players.find(q=>q.id===r.current),q=r.players.find(q=>q!==p);
    for(const [actor,target,index] of [[q,p,1],[p,p,1],[p,q,-1],[p,q,5],[p,q,1.1]])
      assert.throws(()=>command(r,actor,'cut',{target:target.id,index}));
    do{choose(r,kind);tick(r)}while(!r.winner);
    assert.equal(r.winner,kind==='alarm'?'Spectre':'Vega');
    assert.equal(r.phase,'finished');
    assert.equal(expire(r),false);
  }
});
test('Signal · minuterie et absence',()=>{
  assert.throws(()=>setup(3));
  assert.throws(()=>setup(9));
  const r=setup(4);
  r.seconds=30;
  tick(r);tick(r);tick(r);
  assert.equal(r.cuts,1);
  assert.equal(advanceAbsent(r,()=>true),false);
  const other=setup(5);
  tick(other);tick(other);
  assert.ok(advanceAbsent(other,()=>true));
  assert.equal(other.cuts,1);
});

test('Signal · confirmations simultanées, doublons et nouveau réglage',()=>{
  const r=createRoom('READY'),a=addPlayer(r,'A'),b=addPlayer(r,'B');
  command(r,a,'ready',{readyAt:0});r.revision++;
  command(r,b,'ready',{readyAt:0});r.revision++;
  assert.ok(a.ready&&b.ready);
  assert.throws(()=>command(r,b,'ready',{readyAt:0}));
  command(r,a,'timer',{seconds:60});r.revision++;
  assert.throws(()=>command(r,a,'ready',{readyAt:2}));
  assert.ok(!a.ready&&!b.ready);
});
