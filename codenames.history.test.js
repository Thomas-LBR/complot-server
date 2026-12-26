const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createRoom,addPlayer,start,command,snapshot,expire}=require('./codenames');

function game(mode='classic'){
 const r=createRoom('CLUES');
 r.mode=mode;
 const players=Array.from({length:mode==='duo'?2:4},(_,i)=>addPlayer(r,'Agent '+i));
 players.forEach(p=>p.ready=true);
 start(r,players[0]);
 const announce=()=>{
   const p=players.find(q=>snapshot(r,q).canClue);
   command(r,p,'clue',{word:'Galaxies',number:3});
   return p;
 };
 const guess=index=>command(r,players.find(q=>snapshot(r,q).canGuess),'guess',{index});
 return {r,announce,guess,host:players[0]};
}
test('Public clues survive turns, reject duplicates, reset for rematch',()=>{
 const {r,announce,guess,host}=game();
 const spy=announce(),i=r.keys.red.indexOf(spy.team);
 guess(i);
 assert.throws(()=>guess(i));
 const j=r.keys.red.indexOf('neutral');
 guess(j);
 const entry=r.clueHistory[0];
 assert.equal(entry.author,spy.name);
 assert.equal(entry.team,spy.team);
 assert.equal(entry.turn,1);
 assert.deepEqual(entry.picks,[i,j].map(index=>({index,word:r.board[index].word,color:r.keys.red[index]})));
 const second=announce();
 assert.notEqual(second.team,spy.team);
 const k=r.keys.red.findIndex((c,n)=>c===spy.team&&n!==i);
 guess(k);
 assert.equal(r.clueHistory[1].picks[0].color,spy.team);
 announce();
 guess(r.keys.red.indexOf('assassin'));
 for(const p of r.players){
   const view=snapshot(r,p);
   assert.deepEqual(view.room.clueHistory,r.clueHistory);
   if(p.role==='agent')assert.equal(view.privateKey,null);
 }
 assert.equal(r.clueHistory[2].picks[0].color,'assassin');
 command(r,host,'rematch');
 assert.deepEqual(snapshot(r,host).room.clueHistory,[]);
});
test('Expired phases and penalty cards never create phantom clues or guesses',()=>{
 const {r,announce,host}=game();
 r.deadline=1;
 expire(r);
 announce();
 command(r,host,'invalidClue');
 command(r,r.players.find(p=>p.team===r.team&&p.role==='spy'),'penaltyCard',{index:r.keys.red.indexOf(r.team)});
 announce();
 assert.deepEqual(r.clueHistory.map(c=>[c.turn,!!c.invalid,c.picks.length]),[[2,true,0],[3,false,0]]);
 r.guessSeconds=1;
 for(let i=0;i<55;i++){r.deadline=1;expire(r);announce();}
 assert.equal(r.history.length,100);
 assert.equal(snapshot(r,host).room.clueHistory.length,57);
});
test('Duo records only the revealed result on the other key and excludes sudden death',()=>{
 const {r,announce,guess}=game('duo');
 const p=announce(),q=r.players.find(x=>x!==p);
 const i=r.keys[p.team].findIndex((c,j)=>c==='neutral'&&r.keys[q.team][j]==='green');
 guess(i);
 assert.deepEqual(snapshot(r,p).room.clueHistory[0].picks,[{word:r.board[i].word,index:i,color:'neutral'}]);
 announce();
 guess(i);
 r.innocent=1;
 command(r,p,'pass');
 assert.equal(r.stage,'sudden');
 guess(r.keys[q.team].findIndex((c,j)=>c==='green'&&i!==j));
 assert.deepEqual(r.clueHistory.map(c=>c.picks.map(x=>x.color)),[['neutral'],['green']]);
});
