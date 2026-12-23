const t=require('node:test'),a=require('node:assert/strict'),g=require('./poker');
t('Holdem · dix classes, roue, kickers et sept cartes',()=>{
 ['♣2 ♥4 ♥5 ♠7 ♠9','♣2 ♥2 ♥5 ♠7 ♠9','♣2 ♥2 ♥5 ♠5 ♠9','♣2 ♥2 ♦2 ♠7 ♠9','♣A ♥2 ♥3 ♠4 ♠5','♠2 ♠4 ♠5 ♠7 ♠9','♣2 ♥2 ♦2 ♠7 ♣7','♣2 ♥2 ♦2 ♠2 ♠9','♠2 ♠3 ♠4 ♠5 ♠6','♣10 ♣V ♣D ♣R ♣A'].forEach((s,i)=>a.equal(g.five(s.split(' ')).tier,i));
 const ev=s=>g.evaluate(s.split(' ')).score;
 a.ok(ev('♣2 ♥2 ♥5 ♠7 ♠9 ♦R ♣A')>ev('♣2 ♥2 ♥5 ♠7 ♠9 ♦R ♣D'));
 a.ok(ev('♣A ♥2 ♥3 ♠4 ♠5 ♠6 ♣D')>ev('♣A ♥2 ♥3 ♠4 ♠5 ♠8 ♣D'));
});
function setup(n){
 const r=g.createRoom('X');for(let i=0;i<n;i++)g.addPlayer(r,'J'+i).ready=true;
 g.command(r,r.players[0],'start');return r;
}
t('Holdem · heads-up, restitution et rotation',()=>{
 const r=setup(2),i=r.active;
 a.equal(i,r.v.sb);a.equal(i,r.v.dealer);
 g.command(r,r.players[i],'act',{choice:'raise',amount:1000});
 g.command(r,r.players[r.active],'act',{choice:'fold'});
 a.equal(r.players[i].score,1020);a.equal(r.v.seats[i].gain,40);
 g.expire(r,r.deadline);a.notEqual(i,r.active);
});
t('Holdem · relance et réouverture cumulative',()=>{
 const r=setup(5);
 a.throws(()=>g.command(r,r.players[r.active],'act',{choice:'raise',amount:39}));
 r.acted[r.active]=20;r.v.price=35;a.ok(!g.moves(r).raise);
 r.v.price=40;a.ok(g.moves(r).raise);
});
t('Holdem · partage de trois pots, jeton impair',()=>{
 const r=setup(4);r.v.dealer=0;r.v.board=['♠10','♠V','♠D','♠R','♠A'];
 r.v.seats.forEach((s,i)=>{s.total=[5,10,15,15][i];s.fold=i===3;r.players[i].score=0});
 a.deepEqual(g.layers(r.v).map(p=>p.amount),[20,15,10]);g.settle(r);
 a.deepEqual(r.players.map(p=>p.score),[6,15,24,0]);
});
for(let n=2;n<=10;n++)t('Holdem · conservation à '+n,()=>{
 const r=setup(n);
 for(let k=0;k<500&&r.phase==='playing';k++){
  if(r.current){
   const m=g.moves(r);const p=r.players[r.active];
   a.ok(!g.snapshot(r,p).room.v.seats.some(s=>s.cards));
   g.command(r,p,'act',k%7===0&&m.raise?{choice:'raise',amount:m.max}:{choice:k%4===0&&m.call?'fold':'call'});
  }else g.expire(r,r.deadline);
  a.equal(r.players.reduce((x,p)=>x+p.score,r.v.pot),1000*n);
 }
});

t('Holdem · deux tapis courts après une mise et plusieurs suivis',()=>{
 for(const last of [39,40]){
  const r=setup(5);
  const initial=r.active;
  const act=(choice,amount)=>g.command(r,r.players[r.active],'act',{choice,amount});
  act('call');
  r.players[r.active].score=30;act('raise',30);
  r.players[r.active].score=last;act('raise',last);
  act('call');act('call');
  a.equal(initial,r.active);
  a.equal(g.moves(r).raise,last===40);
  if(last===39)a.throws(()=>act('raise',60));
  else act('raise',60);
 }
});
