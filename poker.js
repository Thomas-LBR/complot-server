const {factory,shuffle,need,stage,done,round,deck,log}=require('./card-room');
const faces=['2','3','4','5','6','7','8','9','10','V','D','R','A'];
const labels=['Hauteur','Paire','Double paire','Brelan','Quinte','Couleur','Full','Carré','Quinte flush','Royale'];
function five(cards){
 const values=cards.map(c=>faces.indexOf(c.slice(1))+2);
 const count=x=>values.filter(y=>x===y).length;
 const group=[...new Set(values)].sort((a,b)=>count(b)-count(a)||b-a);
 const flush=cards.every(c=>c[0]===cards[0][0]);
 const high=group.length===5?(group[0]-group[4]===4?group[0]:group.join()==='14,5,4,3,2'?5:0):0;
 const a=count(group[0]),b=count(group[1]);
 const tier=flush&&high?(high===14?9:8):a===4?7:a===3&&b===2?6:flush?5:high?4:a===3?3:b===2?2:a===2?1:0;
 const ranks=high?[high]:group;
 let score=tier;for(let i=0;i<5;i++)score=score*15+(ranks[i]||0);
 return {score,cards,label:labels[tier],tier};
}
function evaluate(cards){
 let best;
 for(let i=0;i<7;i++)for(let j=i+1;j<7;j++){
  const h=five(cards.filter((_,k)=>k!==i&&k!==j));
  if(!best||h.score>best.score)best=h;
 }
 return best;
}
function next(r,from,ok){
 for(let k=1;k<=r.players.length;k++){
  const i=(from+k)%r.players.length;if(ok(i))return i;
 }
 return null;
}
function pay(r,i,x){
 const seat=r.v.seats[i],p=r.players[i];
 x=Math.min(p.score,x);p.score-=x;seat.bet+=x;seat.total+=x;r.v.pot+=x;
}
function deal(r){
 const prev=r.v.bb,n=r.players.length;
 round(r);
 const {players,v,options:o}=r;
 if(o.mode==='Libre')for(const p of players)if(!p.score){p.score=o.stack;log(r,p.name+' · recharge virtuelle +'+o.stack)}
 const alive=i=>players[i].score>0;
 const heads=players.filter(p=>p.score).length===2;
 v.big=Math.min(o.big*2**(o.every?Math.floor((r.round-1)/o.every):0),o.stack*n);
 v.small=Math.floor(v.big/2);
 v.bb=prev===undefined?(v.dealer+(heads?1:2))%n:next(r,prev,alive);
 v.sb=heads?next(r,v.bb,alive):prev??(v.bb+n-1)%n;
 v.dealer=heads?v.sb:(v.sb+n-1)%n;
 v.board=[];v.pot=0;v.street='Préflop';v.price=v.raise=v.big;
 r.stock=shuffle(deck(faces));r.burn=[];
 v.seats=players.map((p,i)=>{
  if(alive(i))p.hand=r.stock.splice(0,2);
  return {fold:!alive(i),bet:0,total:0,out:!alive(i)};
 });
 pay(r,v.sb,v.small);pay(r,v.bb,v.big);
 log(r,'Blindes '+v.small+' / '+v.big);
 r.acted=players.map(()=>null);
 proceed(r,v.bb);
}
function layers(v){
 let last=0;
 return [...new Set(v.seats.map(s=>s.total))].filter(Boolean).sort((a,b)=>a-b).map(level=>{
  const donors=v.seats.map((s,i)=>s.total>=level?i:-1).filter(i=>i>=0);
  const amount=(level-last)*donors.length;last=level;
  return {amount,eligible:donors.filter(i=>!v.seats[i].fold)};
 });
}
function settle(r){
 const {v,players}=r,live=v.seats.filter(s=>!s.fold);
 const results=[];
 if(live.length>1)v.seats.forEach((s,i)=>{
  if(!s.fold){s.cards=players[i].hand;s.best=evaluate([...s.cards,...v.board])}
 });
 for(const {amount,eligible} of layers(v)){
  need(eligible.length);
  const points=i=>v.seats[i].best?.score??0;
  const max=Math.max(...eligible.map(points));
  const winners=eligible.filter(i=>points(i)===max).sort((i,j)=>(i-v.dealer-1+players.length)%players.length-(j-v.dealer-1+players.length)%players.length);
  winners.forEach((i,k)=>{
   const gain=Math.floor(amount/winners.length)+Number(k<amount%winners.length);
   players[i].score+=gain;v.seats[i].gain=(v.seats[i].gain||0)+gain;
   const msg=players[i].name+' +'+gain+' · '+(v.seats[i].best?.label??'abandon adverse');
   log(r,msg);results.push(msg);
  });
 }
 v.message=results.join(' / ');v.awards=results;v.pot=0;v.pots=[];
 v.seats.forEach(s=>{s.total=s.bet=0});
 stage(r,'show');
}
function refund(r){
 const seats=r.v.seats,sorted=[...seats].sort((a,b)=>b.bet-a.bet);
 const diff=sorted[0].bet-sorted[1].bet;
 if(!diff)return;
 const i=seats.indexOf(sorted[0]);pay(r,i,-diff);
 log(r,r.players[i].name+' · retour non suivi '+diff);
}
function proceed(r,from){
 const {v,players}=r;
 const live=v.seats.filter(s=>!s.fold);
 const able=i=>!v.seats[i].fold&&players[i].score>0;
 const many=players.filter((_,i)=>able(i)).length>1;
 if(!many)v.price=Math.max(...v.seats.filter(s=>!s.fold).map(s=>s.bet));
 const i=next(r,from,j=>able(j)&&(v.seats[j].bet<v.price||r.acted[j]===null&&many));
 // Outstanding bets are not separate pots until an all-in caps a contribution.
 v.pots=v.seats.some((s,j)=>!s.fold&&!players[j].score)?layers(v).map(p=>p.amount):[];
 if(live.length>1&&i!==null)return stage(r,'bet',i);
 refund(r);
 if(live.length===1||v.board.length===5)return settle(r);
 v.pots=layers(v).map(p=>p.amount);
 if(!many)for(const [j,s] of v.seats.entries())if(!s.fold)s.cards=players[j].hand;
 stage(r,'river');
}
function advance(r){
 const {v,players}=r;
 if(r.stage==='show'){
  if(r.options.mode==='Tournoi'&&players.filter(p=>p.score).length===1)return done(r,'Victoire · '+players.find(p=>p.score).name);
  return deal(r);
 }
 r.burn.push(r.stock.pop());
 v.board.push(...r.stock.splice(0,v.board.length?1:3));
 v.street=['','','','Flop','Turn','River'][v.board.length];log(r,v.street+' · '+v.board.join(' '));
 v.price=0;v.raise=v.big;r.acted.fill(null);
 v.seats.forEach((s,i)=>{s.bet=0;players[i].label=''});
 proceed(r,v.dealer);
}
function moves(r){
 const {active:i,v,players}=r,seat=v.seats[i],max=seat.bet+players[i].score;
 const min=v.price+v.raise;
 const open=(r.acted[i]===null||v.price-r.acted[i]>=v.raise)&&v.seats.some((s,j)=>j!==i&&!s.fold&&players[j].score>0);
 return {call:Math.min(players[i].score,v.price-seat.bet),min, max,raise:open&&max>v.price};
}
function act(r,d){
 const {active:i,players,v}=r,s=v.seats[i],p=players[i],m=moves(r);
 if(d.choice==='fold'){s.fold=true;p.label='Couché'}
 else if(d.choice==='call'){pay(r,i,m.call);p.label=m.call?'Suit '+m.call:'Parole'}
 else{
  const x=d.amount;
  need(d.choice==='raise'&&m.raise&&Number.isInteger(x)&&x<=m.max&&(x>=m.min||x===m.max),'Relance interdite.');
  pay(r,i,x-s.bet);v.raise=Math.max(v.raise,x-v.price);p.label=(v.price?'Relance ':'Mise ')+x;v.price=x;
 }
 if(!p.score)p.label='Tapis '+s.bet;
 log(r,p.name+' · '+p.label);r.acted[i]=v.price;proceed(r,i);
}
const game={deal,moves,act,advance,auto:r=>({choice:moves(r).call?'fold':'call'}),
 validate(r,k,x){need(k==='mode'?['Libre','Tournoi'].includes(x):Number.isInteger(x)&&x>=(k==='stack'?10:k==='big'?2:0)&&x<=(k==='every'?100:1000000))},
 setup(r){need(r.options.big<=r.options.stack,'La grosse blinde dépasse le tapis.');r.players.forEach(p=>p.score=r.options.stack)}};
module.exports={...factory('poker',2,10,{stack:1000,big:20,every:0,mode:'Tournoi'},game),five,evaluate,layers,settle,moves};
