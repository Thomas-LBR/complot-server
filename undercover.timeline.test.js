const test=require('node:test'),assert=require('node:assert/strict');
const E=require('./undercover');
function make(n=6,settings={}){
 const r=E.createRoom('TEST1');
 for(let i=0;i<n;i++)E.addPlayer(r,'P'+i);
 E.command(r,r.players[0],'settings',{...r.settings,...settings});
 r.players.forEach(p=>p.ready=true);
 E.start(r,r.players[0]);return r;
}
function clues(r){
 const order=[...r.queue];
 for(const id of order)E.command(r,r.players.find(p=>p.id===id),'describe',{clue:'Test '+r.round});
 assert.equal(r.stage,'discussion');
 E.command(r,r.players[0],'openVote');
}
function eject(r,q){
 const alive=r.players.filter(p=>p.alive);
 for(const p of alive)E.command(r,p,'vote',{id:p===q?alive.find(a=>a!==q).id:q.id,ballot:r.ballot});
}
test('20 joueurs · toute la chronologie survit à la rotation du journal',()=>{
 const r=make(20);
 for(let i=0;i<10;i++){
  clues(r);eject(r,r.players.find(p=>p.alive&&p.camp==='civil'));
 }
 const p=r.players[0],s=E.snapshot(r,p);
 assert.equal(s.room.history.length,100);
 assert.equal(s.room.clues.length,155);
 assert.equal(s.room.eliminations.length,10);
 assert.ok(s.room.clues.every(c=>c.at>0&&c.id&&c.round&&c.order));
 assert.equal(s.room.pair,null);
 assert.ok(!s.room.players.some(q=>q.alive&&q.camp));
 assert.throws(()=>E.command(r,r.players.find(p=>!p.alive),'describe',{clue:'Test'}));
});
test('Vote secret, égalité, révision concurrente et nouveau scrutin',()=>{
 const r=make(4);clues(r);const [a,b,c,d]=r.players;
 r.revision=10;
 const ballot=r.ballot;
 E.command(r,a,'vote',{id:b.id,ballot});
 assert.ok(E.acceptRevision(r,'vote',{ballot},9));
 const s=E.snapshot(r,c);
 assert.equal(s.room.voteCount,1);assert.equal(s.room.voted,undefined);assert.equal(s.room.votes,undefined);
 assert.ok(E.snapshot(r,a).hasVoted);assert.ok(!s.hasVoted);
 assert.throws(()=>E.command(r,a,'vote',{id:c.id}));
 for(const [p,q] of [[b,a],[c,b],[d,a]])E.command(r,p,'vote',{id:q.id});
 assert.equal(r.stage,'revote');assert.equal(r.polls[0].counts[b.id],2);
 assert.ok(!E.acceptRevision(r,'vote',{ballot},9));
 assert.throws(()=>E.command(r,c,'vote',{id:b.id,ballot}));
 assert.throws(()=>E.command(r,c,'vote',{id:d.id}));
});
test('Délais configurables, absence de vote et tentative expirée',()=>{
 const r=make(5,{undercover:0,white:1,clueTime:15,talkTime:30,voteTime:60,whiteTime:15});
 const advance=()=>{assert.equal(E.expire(r,r.deadline-1),false);assert.equal(E.expire(r,r.deadline),true)};
 advance();assert.ok(r.clues[0].skipped);
 while(r.queue.length)advance();
 advance();assert.equal(r.stage,'vote');advance();assert.equal(r.round,2);
 while(r.queue.length)advance();advance();
 eject(r,r.players.find(p=>p.camp==='white'));
 assert.equal(r.stage,'white');assert.equal(E.snapshot(r,r.players[0]).room.pair,null);
 advance();assert.equal(r.winner,'civil');assert.equal(r.deadline,null);
});
test('Revanche, catégorie, scores et victoire infiltrés',()=>{
 const r=make(3,{category:'Cuisine'});const [host]=r.players;
 const pair=r.pair;
 clues(r);eject(r,r.players.find(p=>p.camp==='civil'));
 assert.equal(r.winner,'infiltrators');E.command(r,host,'rematch');
 assert.equal(r.clues.length,0);assert.equal(r.polls.length,0);
 r.players.forEach(p=>p.ready=true);E.start(r,host);assert.ok(r.pair.every(w=>!pair.includes(w)));
 assert.equal(r.deadline,null);
});


test('Tentative ratée, conservation des indices et reprise sans divulgation',()=>{
 const r=make(6,{white:1});
 clues(r);
 const w=r.players.find(p=>p.camp==='white');
 eject(r,w);
 assert.equal(r.stage,'white');
 const q=r.players.find(p=>p.camp==='undercover');
 assert.throws(()=>E.command(r,q,'white',{word:r.pair[0]}));
 E.command(r,w,'white',{word:'zzzz'});
 assert.equal(r.round,2);
 assert.equal(E.snapshot(r,q).room.clues.length,6);
 assert.ok(!JSON.stringify(E.snapshot(r,q)).includes('"'+r.pair[0]+'"'));
 assert.equal(E.snapshot(r,w).secret.word,null);
 assert.throws(()=>E.command(r,w,'white',{word:r.pair[0]}));
});
