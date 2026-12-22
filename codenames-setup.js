const {randomInt} = require('node:crypto');
const check = (ok, message) => { if (!ok) throw Error(message); };
const teams = ['red','blue'];
function problems(r) {
  const issues=[];
  const min=r.mode==='duo'?2:4;
  if(r.players.length<min) issues.push('Il faut au moins '+min+' joueurs.');
  if(r.players.some(p=>!p.team)) issues.push('Place les joueurs sans équipe.');
  for (const team of teams) {
    const label=team==='red'?'Rouges':'Bleus';
    const group=r.players.filter(p=>p.team===team);
    if(!group.length) issues.push(label+' · équipe vide.');
    else if(r.mode==='classic') {
      if(group.filter(p=>p.role==='spy').length!==1) issues.push(label+' · il faut un maître-espion.');
      if(!group.some(p=>p.role==='agent')) issues.push(label+' · il manque un agent.');
    }
  }
  return issues;
}
function arrange(r,random) {
  const pool=[...r.players];
  if(random) for(let i=pool.length-1;i>0;i--){
    const j=randomInt(i+1);
    [pool[i],pool[j]]=[pool[j],pool[i]];
  }
  // Prefer existing seats and spies when balancing. Leave only the surplus to move.
  const sides=teams.map(()=>[]);
  const sizes=[Math.ceil(pool.length/2),Math.floor(pool.length/2)];
  if(!random && pool.filter(p=>p.team==='blue').length>pool.length/2) sizes.reverse();
  if(!random) for(const [i,t] of teams.entries()){
    const keep=pool.filter(p=>p.team===t).sort((a,b)=>Number(b.role==='spy')-Number(a.role==='spy')).slice(0,sizes[i]);
    sides[i].push(...keep);
    for(const p of keep) pool.splice(pool.indexOf(p),1);
  }
  sides.forEach((side,i)=>{
    while(side.length<sizes[i]) side.push(pool.shift());
    side.forEach((p,j)=>Object.assign(p,{team:teams[i],role:j?'agent':'spy',ready:false}));
  });
}
function configure(r,p,event,d) {
  check(r.phase==='waiting','Les équipes sont verrouillées pendant la partie.');
  const host=r.hostId===p.id;
  if(event==='seat'){
    const target=d.id===undefined?p:r.players.find(q=>q.id===d.id);
    check(target&&(host||target===p),'Seul l’hôte peut déplacer un autre joueur.');
    check((teams.includes(d.team)||d.team===null)&&['spy','agent'].includes(d.role),'Équipe ou rôle invalide.');
    const role=d.team===null?'agent':d.role;
    if(role==='spy'){
      const old=r.players.find(q=>q!==target&&q.team===d.team&&q.role==='spy');
      check(!old||host,'Ce poste est déjà occupé.');
      if(old) Object.assign(old,{role:'agent',ready:false});
    }
    Object.assign(target,{team:d.team,role,ready:false});
    return;
  }
  check(host,'Réglages réservés à l’hôte.');
  if(event==='arrange'){
    check(['balance','random'].includes(d.method),'Méthode inconnue.');
    return arrange(r,d.method==='random');
  }
  const options={};
  for(const key of ['mode','turns','errors','clueSeconds','guessSeconds']){
    options[key]=d[key]===undefined?r[key]:d[key];
  }
  check(['classic','duo'].includes(options.mode),'Mode invalide.');
  check(Number.isInteger(options.turns)&&options.turns>=5&&options.turns<=11&&Number.isInteger(options.errors)&&options.errors>=0&&options.errors<=options.turns,'Paramètres de mission invalides.');
  for(const value of [options.clueSeconds,options.guessSeconds]){
    check(value===0||(Number.isInteger(value)&&value>=5&&value<=3600),'Durée attendue de 5 à 3 600 secondes, ou 0 pour illimité.');
  }
  Object.assign(r,options);
  r.players.forEach(q=>q.ready=false);
}
module.exports={configure,problems};
