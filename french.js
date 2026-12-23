const {factory,shuffle,need,stage,done,remove,round,deck,log,suits}=require('./card-room');
const faces=['1','2','3','4','5','6','7','8','9','10','V','C','D','R'];
const names=['Passer','Prise','Garde','Sans','Contre'],exc='EX',ends=['T1','T21',exc];
const trump=c=>c[0]==='T',special=c=>trump(c)||c===exc;
const rank=c=>trump(c)?Number(c.slice(1)):faces.indexOf(c.slice(1));
const sort=h=>h.sort((a,b)=>('♠♥♦♣TE'.indexOf(a[0])-'♠♥♦♣TE'.indexOf(b[0]))||rank(a)-rank(b));
const value=c=>ends.includes(c)?9:trump(c)?1:Math.max(1,2*rank(c)-17);
const thresholds={3:[13,15,18],4:[10,13,15],5:[8,10,13]};
const side=(r,i)=>i===r.v.taker||i===r.mate;
function deal(r){
 round(r);
 const n=r.players.length,v=r.v;
 const cards=shuffle([...deck(faces),...Array.from({length:21},(_,i)=>'T'+(i+1)),exc]);
 v.size=n===5?3:6;v.bid=0;v.handfuls=[];v.contract='Enchères';
 r.mate=null;r.piles=[[],[]];r.adjust=0;r.tricks=[];r.bids=0;r.lead=(v.dealer+1)%n;
 r.dog=cards.splice(0,v.size);
 const count=cards.length/n;
 for(const p of r.players)p.hand=sort(cards.splice(0,count));
 if(r.players.some(p=>p.hand.includes('T1')&&p.hand.filter(special).length===1)){
  v.message='Petit sec · redistribution';log(r,v.message);stage(r,'pass');return;
 }
 stage(r,'bid',r.lead);
}
function legal(r,h){
 const v=r.v,lead=v.trick.find(t=>t.card!==exc)?.card[0];
 if(!lead){
  if(v.call&&!r.tricks.length){
   const ok=h.filter(c=>c[0]!==v.call[0]||c===v.call);
   if(ok.length)return ok;
  }
  return h;
 }
 if(lead!=='T'&&h.some(c=>c[0]===lead))return h.filter(c=>c[0]===lead||c===exc);
 if(!h.some(trump))return h;
 const high=Math.max(0,...v.trick.filter(t=>trump(t.card)).map(t=>rank(t.card)));
 const over=h.some(c=>trump(c)&&rank(c)>high);
 return h.filter(c=>c===exc||trump(c)&&(!over||rank(c)>high));
}
function moves(r){
 const {active:i,v,stage:s}=r,h=r.players[i].hand;
 if(s==='bid')return {choices:['Passer',...names.slice(v.bid+1)]};
 if(s==='call'){
  const choices=[];
  for(const f of ['R','D','C','V']){
   const set=suits.map(x=>x+f);choices.push(...set);
   if(!set.every(c=>h.includes(c)))break;
  }
  return {choices};
 }
 if(s==='discard'){
  const plain=h.filter(c=>!special(c)&&c[1]!=='R');
  return {amount:v.size,forced:Math.max(0,v.size-plain.length),cards:plain.length>=v.size?plain:[...plain,...h.filter(c=>trump(c)&&!ends.includes(c))]};
 }
 if(s==='slam')return {choices:['Jouer','Chelem']};
 const shown=i===v.taker?v.shown??[]:[];
 const pool=[...h.filter(special),...shown];
 const levels=thresholds[r.players.length].filter(k=>k<=pool.length);
 const announce=!r.tricks.length&&!v.handfuls.some(x=>x.i===i)&&levels.length;
 return {cards:legal(r,h),levels:announce?levels:[],pool:announce?pool:[],shown};
}
function contract(r){
 const v=r.v;
 if(v.bid<=2){
  v.dog=sort([...r.dog]);stage(r,'dog');
 }else{
  r.piles[v.bid===3?1:0].push(...r.dog);r.dog=[];
  stage(r,'slam',v.taker);
 }
}
function score(r){
 const {v,players}=r;
 const hands=r.tricks,final=hands.at(-1),all=hands.every(t=>t.attack),none=hands.every(t=>!t.attack);
 const cards=r.piles[1],bouts=cards.filter(c=>ends.includes(c)).length;
 const raw=(cards.reduce((sum,c)=>sum+value(c),0)+r.adjust)/2;
 const target=[56,51,41,36][bouts],win=raw>=target;
 const points=win?Math.ceil(raw):Math.floor(raw);
 const little=final.cards.includes('T1')?final:(all&&final.cards.includes(exc)&&hands.at(-2)?.cards.includes('T1')?hands.at(-2):null);
 const mult=[0,1,2,4,6][v.bid],bonus=v.handfuls.reduce((sum,x)=>sum+x.bonus,0);
 const slam=v.slam?(all?400:-200):all?200:none?-200:0;
 const unit=((win?1:-1)*(25+Math.abs(points-target))+(little?little.attack?10:-10:0))*mult+(win?bonus:-bonus)+slam;
 v.partner=r.mate;
 const defenders=players.filter((_,i)=>!side(r,i)).length;
 players.forEach((p,i)=>{
  const change=unit*(i===v.taker?defenders-(r.mate===null?0:1):i===r.mate?1:-1);
  p.score+=change;p.label=(change>=0?'+':'')+change;
 });
 v.message=(win?'Réussi':'Chute')+' · '+points+'/'+target+' · '+unit;
 log(r,v.message+' · '+bouts+' bout(s) ×'+mult+(little?' · Petit au bout':'')+' · poignées '+bonus+' · chelem '+slam+(r.mate!==null?' · partenaire '+players[r.mate].name:''));
 stage(r,'score');
}
function resolve(r){
 const {v,players}=r,final=!players[0].hand.length;
 const live=v.trick.filter(t=>t.card!==exc),lead=live[0].card[0];
 const strength=c=>trump(c)?30+rank(c):c[0]===lead?rank(c):-1;
 const joker=v.trick.find(t=>t.card===exc);
 const sweep=final&&joker&&r.tricks.every(t=>t.attack===side(r,joker.i));
 const winner=sweep?joker:live.reduce((a,b)=>strength(a.card)>strength(b.card)?a:b);
 const attack=side(r,winner.i);
 v.best=winner.i;players[v.best].won++;
 for(const t of v.trick){
  // When the Excuse returns to its owner the opposite camp receives half a point.
  const owner=t.card===exc&&!final?side(r,t.i):attack;
  if(owner!==attack)r.adjust+=owner?-1:1;
  r.piles[Number(owner)].push(t.card);
 }
 r.tricks.push({attack,cards:v.trick.map(t=>t.card)});
 log(r,players[v.best].name+' remporte le pli.');
 if(final)score(r);else stage(r,'trick');
}
function act(r,d){
 const {v,active:i,players}=r,p=players[i],m=moves(r),next=(i+1)%players.length;
 if(m.choices){
  const c=d.choice;need(m.choices.includes(c));log(r,p.name+' · '+c);
  if(r.stage==='bid'){
   p.label=c;r.bids++;
   if(c!=='Passer'){v.taker=i;v.bid=names.indexOf(c);v.contract=c}
   if(r.bids<players.length&&v.bid<4)return stage(r,'bid',next);
   if(!v.bid){v.message='Tous passent';return stage(r,'pass')}
   players.forEach(q=>q.label='');
   if(players.length===5)return stage(r,'call',v.taker);
   return contract(r);
  }
  if(r.stage==='call'){
   v.call=c;
   const j=players.findIndex(q=>q.hand.includes(c));r.mate=j<0||j===i?null:j;
   return contract(r);
  }
  v.slam=c==='Chelem';return stage(r,'play',v.slam?i:r.lead);
 }
 if(r.stage==='discard'){
  const a=d.cards;
  need(Array.isArray(a)&&a.length===m.amount&&new Set(a).size===a.length&&a.every(c=>m.cards.includes(c))&&a.filter(trump).length===m.forced,'Écart interdit.');
  for(const c of a)remove(p.hand,c);
  r.piles[1].push(...a);
  v.shown=a.filter(trump);log(r,'Écart confirmé '+v.shown.join(' '));
  return stage(r,'slam',i);
 }
 if(d.cards){
  const a=d.cards;
  need(Array.isArray(a)&&m.levels.includes(a.length)&&new Set(a).size===a.length&&a.every(c=>m.pool.includes(c))&&(!a.includes(exc)||a.length===m.pool.length));
  const bonus=[20,30,40][thresholds[players.length].indexOf(a.length)];
  v.handfuls.push({i,bonus,cards:sort(a).reverse()});v.message=p.name+' · poignée '+bonus;
  log(r,v.message+' · '+a.join(' '));return;
 }
 const c=d.card;need(m.cards.includes(c));remove(p.hand,c);
 if(c===v.call){v.partner=r.mate;v.message=r.mate===null?'Jeu solo':p.name+' rejoint la prise';log(r,v.message)}
 v.trick.push({i,card:c});log(r,p.name+' joue '+c);
 if(v.trick.length<players.length)return stage(r,'play',next);
 resolve(r);
}
function advance(r){
 const {v,players}=r;
 if(r.stage==='dog'){
  const p=players[v.taker];p.hand=sort([...p.hand,...r.dog]);r.dog=[];delete v.dog;
  return stage(r,'discard',v.taker);
 }
 if(r.stage==='trick'){v.trick=[];v.message='';stage(r,'play',v.best);v.best=null;return}
 if(r.stage==='score'&&r.options.rounds&&r.tricks&&r.completed+1>=r.options.rounds){
  const high=Math.max(...players.map(p=>p.score));
  return done(r,'Victoire · '+players.filter(p=>p.score===high).map(p=>p.name).join(' & '));
 }
 if(r.stage==='score')r.completed++;
 deal(r);
}
function auto(r){
 const m=moves(r);
 return m.choices?{choice:m.choices[0]}:m.amount?{cards:m.cards.slice(0,m.amount)}:{card:m.cards[0]};
}
module.exports={...factory('french',3,5,{rounds:5},{setup:r=>{r.completed=0},deal,moves,act,advance,auto,
 validate:(r,k,x)=>need(Number.isInteger(x)&&x>=0&&x<=100)}),legal,value,score,thresholds};
