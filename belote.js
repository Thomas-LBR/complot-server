const {factory,shuffle,need,stage,done,remove,round,deck,log,suits}=require('./card-room');
const plain=['7','8','9','V','D','R','10','A'],trumps=['7','8','D','R','10','A','9','V'];
const rank=(c,t)=>(c[0]===t?trumps:plain).indexOf(c.slice(1));
function sort(p,t){p.hand.sort((a,b)=>suits.indexOf(a[0])-suits.indexOf(b[0])||rank(a,t)-rank(b,t))}
function best({trick,trump}){
 const value=c=>(c[0]===trump?20:c[0]===trick[0].card[0]?10:0)+rank(c,trump);
 return trick.reduce((a,b)=>value(a.card)>value(b.card)?a:b);
}
function legal(v,i,hand){
 if(!v.trick.length)return hand;
 const lead=v.trick[0].card[0],follow=hand.filter(c=>c[0]===lead),top=best(v);
 if(lead!==v.trump){
  if(follow.length)return follow;
  if(top.i%2===i%2)return hand;
 }
 const ts=hand.filter(c=>c[0]===v.trump);
 const over=ts.filter(c=>top.card[0]!==v.trump||rank(c,v.trump)>rank(top.card,v.trump));
 return over.length?over:ts.length?ts:hand;
}
function deal(r){
 round(r);
 const v=r.v;
 v.points=[0,0];v.bonus=[0,0];v.turn=1;v.bank=r.bank;
 r.stock=shuffle(deck(plain));
 for(const p of r.players){p.hand=r.stock.splice(0,5);sort(p);p.pair=false}
 v.offer=r.stock.pop();stage(r,'bid',(v.dealer+1)%4);
}
function moves(r){
 const {v,active:i}=r;
 return r.stage==='bid'?{choices:['Passer',...(v.turn===1?[v.offer[0]]:suits.filter(s=>s!==v.offer[0]))]}:
 {cards:legal(v,i,r.players[i].hand)};
}
function settle(r){
 const {v,players}=r,a=v.taker%2,b=1-a;
 const totals=v.points.map((x,i)=>x+v.bonus[i]);
 const tie=totals[a]===totals[b],win=totals[a]>totals[b],cap=v.points.includes(252);
 const gains=totals.slice();
 if(tie){r.bank+=gains[a];gains[a]=0}
 else{
  if(!win){gains[a]=v.bonus[a];gains[b]=(cap?252:162)+v.bonus[b]}
  gains[win?a:b]+=r.bank;r.bank=0;
 }
 v.bank=r.bank;
 players.forEach((p,i)=>p.score+=gains[i%2]);
 v.message=(cap?'Capot · ':'')+(tie?'Litige '+r.bank:win?'Contrat réussi':'Chute')+' · A +'+gains[0]+' / B +'+gains[1];
 log(r,v.message);stage(r,'score');
}
function act(r,d){
 const {active:i,v,players}=r,p=players[i],next=(i+1)%4;
 if(r.stage==='bid'){
  need(moves(r).choices.includes(d.choice));
  p.label=d.choice;log(r,p.name+' · '+d.choice);
  if(d.choice==='Passer'){
   if(i===v.dealer){
    if(v.turn===2){v.message='Tous passent · redistribution';stage(r,'pass');return}
    v.turn++;players.forEach(q=>q.label='');
   }
   stage(r,'bid',next);return;
  }
  v.trump=d.choice;v.taker=i;p.hand.push(v.offer);v.offer=null;
  for(const q of players){
   q.hand.push(...r.stock.splice(0,8-q.hand.length));sort(q,v.trump);
   q.pair=['R','D'].every(x=>q.hand.includes(v.trump+x));q.label='';
  }
  v.message=p.name+' prend à '+v.trump;stage(r,'play',(v.dealer+1)%4);return;
 }
 const c=d.card;
 need(moves(r).cards.includes(c));remove(p.hand,c);
 v.message='';
 if(p.pair&&c[0]===v.trump&&['R','D'].includes(c[1])){
  const second=!!v.bonus[i%2];v.bonus[i%2]=20;
  v.message=p.name+' · '+(second?'Rebelote':'Belote');log(r,v.message);
 }
 v.trick.push({card:c,i});log(r,p.name+' joue '+c);
 if(v.trick.length<4){stage(r,'play',next);return}
 const j=best(v).i;v.best=j;players[j].won++;
 for(const {card} of v.trick)v.points[j%2]+=(card[0]===v.trump?[0,0,3,4,10,11,14,20]:[0,0,0,2,3,4,10,11])[rank(card,v.trump)];
 log(r,players[j].name+' remporte le pli.');
 if(!p.hand.length){
  v.points[j%2]+=players[j].won+players[(j+2)%4].won===8?100:10;
  settle(r);
 }else stage(r,'trick');
}
function advance(r){
 const {v,players:[a,b]}=r;
 if(r.stage==='trick'){v.trick=[];v.message='';stage(r,'play',v.best);v.best=null;return}
 if(!r.bank&&a.score!==b.score&&Math.max(a.score,b.score)>=r.options.goal)return done(r,'Victoire équipe '+(a.score>b.score?'A':'B')+' · '+a.score+' / '+b.score);
 deal(r);
}
const game={deal,moves,act,advance,auto:r=>r.stage==='bid'?{choice:'Passer'}:{card:moves(r).cards[0]},
 validate(r,k,x){need(k==='goal'?Number.isInteger(x)&&x>=1&&x<=100000:x==='random'||r.players.some(p=>p.id===x&&p.id!==r.hostId))},
 setup(r){
  r.players.forEach((p,i)=>p.lobbySeat??=i);
  const host=r.players.find(p=>p.id===r.hostId),others=shuffle(r.players.filter(p=>p!==host));
  const partner=others.find(p=>p.id===r.options.partner)??others[0];
  const [a,b]=others.filter(p=>p!==partner);
  r.players=[host,a,partner,b];r.bank=0;
 }};
module.exports={...factory('belote',4,4,{goal:701,partner:'random'},game),legal,best,settle};
