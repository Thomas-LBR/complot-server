const t=require('node:test'),a=require('node:assert/strict'),g=require('./french');
for(const n of [3,4,5])for(const choice of ['Prise','Garde','Sans','Contre'])t('Tarot '+n+' · '+choice,()=>{
 const r=g.createRoom('X');
 for(let i=0;i<n;i++)g.addPlayer(r,'J'+i).ready=true;
 g.command(r,r.players[0],'start');
 const tick=()=>g.expire(r,r.deadline);
 while(r.stage==='pass')tick();
 const move=d=>g.command(r,r.players[r.active],'act',d);
 const choices=()=>g.snapshot(r,r.players[r.active]).moves;
 a.equal(r.dog.length,n===5?3:6);
 a.equal(r.players[0].hand.length,{3:24,4:18,5:15}[n]);
 move({choice});while(r.stage==='bid')move({choice:'Passer'});
 if(n===5){move({choice:'♠R'});a.equal(r.v.partner,undefined)}
 if(r.stage==='dog'){
  tick();const m=choices();a.throws(()=>move({cards:Array(m.amount).fill('T1')}));
  a.ok(!m.cards.some(c=>['T1','T21','EX'].includes(c)||c[1]==='R'));
  move({cards:m.cards.slice(0,m.amount)});
 }
 move({choice:'Jouer'});
 while(r.stage!=='score'){
  if(!r.current)tick();
  else move({card:choices().cards[0]});
 }
 const cards=r.piles.flat();a.equal(cards.length,78);a.equal(new Set(cards).size,78);
 a.equal(cards.reduce((x,c)=>x+g.value(c),0),182);
 a.equal(r.players.reduce((x,p)=>x+p.score,0),0);
});
t('Tarot · Excuse, coupe et montée',()=>{
 const r={v:{trick:[{card:'EX'},{card:'♣R'},{card:'T9'}]}};
 a.deepEqual(g.legal(r,['T3','T10','EX']),['T10','EX']);
 a.deepEqual(g.legal(r,['T3','♣1','EX']),['♣1','EX']);
});
t('Tarot · chelem annoncé, poignée et petit au bout',()=>{
 const r=g.createRoom('X');for(let i=0;i<4;i++)g.addPlayer(r,'J'+i);
 r.v={handfuls:[{bonus:20}],bid:2,taker:0,slam:true};r.tricks=[{attack:true,cards:['T1']}];
 r.piles=[[],['T1','T21','EX',...Array(9).fill('♣R')]];r.adjust=0;r.mate=null;
 g.score(r);a.equal(r.players[0].score,3*(43*2+20+400+20));
});

t('Tarot · seuils des quatre nombres de bouts et arrondi au camp gagnant',()=>{
 for(let bouts=0;bouts<=3;bouts++)for(const delta of [-.5,0,.5]){
  const r=g.createRoom('X');for(let i=0;i<5;i++)g.addPlayer(r,'P'+i);
  const target=[56,51,41,36][bouts];
  r.mate=1;r.v={handfuls:[],bid:1,taker:0};r.tricks=[{attack:true,cards:[]},{attack:false,cards:[]}];
  const cards=['T1','T21','EX'].slice(0,bouts);
  r.piles=[[],cards];r.adjust=2*(target+delta)-9*bouts;
  g.score(r);
  const unit=delta<0?-26:delta>0?26:25;
  a.deepEqual(r.players.map(p=>p.score),[2*unit,unit,-unit,-unit,-unit]);
 }
});
t('Tarot · appel caché et poignée avec Excuse',()=>{
 const r=g.createRoom('X');for(let i=0;i<5;i++)g.addPlayer(r,'P'+i);
 const [p,q]=r.players;
 Object.assign(r,{stage:'call',phase:'playing',current:p.id,active:0,tricks:[],dog:[],piles:[[],[]],v:{taker:0,bid:3,handfuls:[],trick:[]}});
 p.hand=['♠1','EX','T1','T2','T3','T4','T5','T6','T7','T8'];q.hand=['♠R'];
 g.command(r,p,'act',{choice:'♠R'});
 a.equal(r.mate,1);a.equal(g.snapshot(r,p).room.v.partner,undefined);
 g.command(r,p,'act',{choice:'Chelem'});
 a.ok(!g.snapshot(r,p).moves.cards.includes('♠1'));
 a.throws(()=>g.command(r,p,'act',{cards:p.hand.slice(1,9)}));
 g.command(r,p,'act',{cards:p.hand.slice(2)});
 a.equal(r.v.handfuls[0].bonus,20);
});
