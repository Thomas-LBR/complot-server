const test=require('node:test'),a=require('node:assert/strict'),g=require('./belote');
test('Belote · coupe, surcoupe, partenaire, atout',()=>{
 const v={trump:'♥',trick:[{i:0,card:'♠A'},{i:1,card:'♥9'}]},h=['♣7','♥7','♥V'];
 a.deepEqual(g.legal(v,2,h),['♥V']);a.deepEqual(g.legal(v,3,h),h);
 a.deepEqual(g.legal(v,2,h.slice(0,2)),['♥7']);
 a.deepEqual(g.legal(v,2,[...h,'♠7']),['♠7']);
 v.trick.shift();a.deepEqual(g.legal(v,3,h),['♥V']);
});
test('Belote · passes, deuxième tour, conservation, belote et dix de der',()=>{
 const r=g.createRoom('X');
 for(let i=0;i<4;i++)g.addPlayer(r,'P'+i).ready=true;
 g.command(r,r.players[0],'start');
 const act=d=>g.command(r,r.players[r.active],'act',d);
 for(let i=0;i<8;i++)act({choice:'Passer'});
 a.equal(r.stage,'pass');g.expire(r,r.deadline);
 for(let i=0;i<4;i++)act({choice:'Passer'});
 a.throws(()=>act({choice:r.v.offer[0]}));
 act({choice:g.snapshot(r,r.players[r.active]).moves.choices[1]});
 a.equal(new Set(r.players.flatMap(p=>p.hand)).size,32);
 const pair=r.players.some(p=>p.pair);
 while(r.stage!=='score'){
  if(!r.current)g.expire(r,r.deadline);
  else act({card:g.snapshot(r,r.players[r.active]).moves.cards[0]});
 }
 a.equal(r.v.bonus.reduce((x,y)=>x+y),pair?20:0);
 a.ok([162,252].includes(r.v.points[0]+r.v.points[1]));
});
test('Belote · litige, chute, capot',()=>{
 const r=g.createRoom('X');r.bank=0;
 for(let i=0;i<4;i++)g.addPlayer(r,'P'+i);
 r.v={points:[81,81],bonus:[0,0],taker:0};g.settle(r);a.equal(r.bank,81);
 r.v.points=[50,112];r.v.bonus=[20,0];g.settle(r);
 a.deepEqual(r.players.map(p=>p.score),[20,324,20,324]);
 r.v.points=[252,0];g.settle(r);a.equal(r.players[0].score,292);
});
