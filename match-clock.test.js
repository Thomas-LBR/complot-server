const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {io}=require('socket.io-client');
const {createGameServer}=require('./server');
const {begin,clock,record}=require('./match-clock');
const g=require('./codenames');

test('Horloge · partie, manche, intermission, nouvelle série',()=>{
  const r={phase:'waiting',round:0,players:[]};
  assert.equal(clock(r),null);
  r.phase='playing';r.round=1;
  begin(r,100);
  assert.equal(clock(r,300).startedAt,100);
  r.phase='finished';
  assert.equal(clock(r,1500).endedAt,1500);
  assert.equal(clock(r,9000).endedAt,1500);
  assert.equal(record(r,{text:'Fin'}).elapsed,1400);
  r.phase='playing';r.round=2;
  const c=clock(r,9500);
  assert.equal(c.pausedMs,8000);
  assert.equal(c.roundStartedAt,9500);
  assert.equal(c.endedAt,null);
  begin(r,10000);
  assert.equal(clock(r).startedAt,10000);
});
function fixture(mode='classic'){
  const r=g.createRoom('TEST1');
  for(let i=0;i<6;i++)g.addPlayer(r,'J'+i);
  const [host,guest]=r.players;
  g.command(r,host,'settings',{mode,clueSeconds:30,guessSeconds:90});
  return {r,host,guest};
}
function launch(r){
  r.players.forEach(p=>p.ready=true);
  g.start(r,r.players[0]);
}
test('Équipes, postes, permissions et durées',()=>{
  const {r,host,guest}=fixture();
  const cmd=(who,event,d)=>g.command(r,who,event,d);
  for(const time of [-1,1,1.3,3601,'30',null])assert.throws(()=>cmd(host,'settings',{clueSeconds:time}));
  assert.equal(r.clueSeconds,30);
  assert.throws(()=>cmd(guest,'settings',{clueSeconds:0}));
  assert.throws(()=>cmd(guest,'seat',{id:host.id,role:'spy',team:'blue'}));
  assert.throws(()=>cmd(guest,'arrange',{method:'random'}));
  cmd(guest,'seat',{team:null,role:'agent'});
  assert.throws(()=>launch(r),/sans équipe/);
  cmd(host,'seat',{id:guest.id,role:'spy',team:'red'});
  assert.equal(host.role,'agent');
  for(const method of ['balance','random']){
    cmd(host,'arrange',{method});
    for(const t of ['red','blue']){
      const team=r.players.filter(p=>p.team===t);
      assert.equal(team.length,3);
      assert.equal(team.filter(p=>p.role==='spy').length,1);
    }
    assert.ok(r.players.every(p=>!p.ready));
  }
  launch(r);
  assert.throws(()=>cmd(host,'settings',{clueSeconds:0}));
});
for(const mode of ['classic','duo'])test(mode+' · indice, recherche, expiration et confidentialité',()=>{
  const {r}=fixture(mode);launch(r);
  const spy=()=>r.players.find(p=>g.snapshot(r,p).canClue);
  assert.equal(r.deadline-r.phaseStartedAt,30000);
  const team=r.team;
  assert.equal(g.expire(r,r.deadline-1),false);
  assert.equal(g.expire(r,r.deadline),true);
  assert.notEqual(r.team,team);
  assert.equal(r.revision,1);
  g.command(r,spy(),'clue',{word:'Marsupial',number:2});
  const agent=r.players.find(p=>g.snapshot(r,p).canGuess);
  const deadline=r.deadline;
  assert.equal(deadline-r.phaseStartedAt,90000);
  g.command(r,agent,'guess',{index:r.keys[r.team].indexOf(mode==='duo'?'green':r.team)});
  assert.equal(r.deadline,deadline);
  const other=g.snapshot(r,agent);
  assert.ok(other.room.history.every(e=>e.at>0&&e.elapsed>=0));
  assert.equal(other.allKeys,null);
  if(mode==='classic')assert.equal(other.privateKey,null);
  const before=JSON.stringify(r.board);
  r.deadline=Date.now()-1;
  assert.throws(()=>g.command(r,agent,'guess',{index:1}),/Temps/);
  assert.equal(JSON.stringify(r.board),before);
  assert.equal(r.stage,'clue');
  g.command(r,r.players[0],'abort');
  assert.equal(r.deadline,null);
  if(mode==='classic')assert.equal(g.snapshot(r,agent).privateKey,null);
});
test('Socket.IO · délai réel, reconnexion, rejet tardif et arrêt', {timeout:14000},async t=>{
  const app=createGameServer();
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await app.close();});
  const {r,host}=fixture();
  g.command(r,host,'settings',{clueSeconds:5,guessSeconds:0});
  launch(r);
  for(const p of r.players) if(p!==host) p.connected=false;
  app.codenames.rooms.set(r.code,r);
  app.codenames.sessions.set(host.token,{code:r.code,id:host.id});
  async function connect(){
    const s=io('http://127.0.0.1:'+app.server.address().port+'/codenames',{transports:['websocket'],auth:{token:host.token},forceNew:true,autoConnect:false});
    clients.push(s);
    const ready=once(s,'state');s.connect();
    return [s,(await ready)[0].room];
  }
  const [first,initial]=await connect();
  first.disconnect();
  const [s,back]=await connect();
  assert.equal(back.clock.startedAt,initial.clock.startedAt);
  assert.equal(back.deadline,initial.deadline);
  const [tick]=await once(s,'state');
  assert.equal(tick.room.action.kind,'timeout');
  assert.equal(tick.room.revision,initial.revision+1);
  const invalid=once(s,'errorMessage');
  s.emit('command',{event:'clue',data:{word:'Lune',number:1},revision:initial.revision});
  assert.match((await invalid)[0],/changé/);
  assert.equal(r.clue,null);
  assert.ok((await s.emitWithAck('switchGame',{game:'salon',code:r.code,endMatch:true})).ok);
  assert.equal(app.codenames.rooms.size,0);
});

test('Socket.IO · deux agents envoient la même proposition, un seul effet', {timeout:8000}, async t=>{
  const app=createGameServer();
  const clients=[];
  t.after(async()=>{clients.forEach(s=>s.disconnect());await app.close();});
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  const {r}=fixture();
  launch(r);
  const spy=r.players.find(p=>g.snapshot(r,p).canClue);
  g.command(r,spy,'clue',{word:'Rubellite',number:2});
  app.codenames.rooms.set(r.code,r);
  const agents=r.players.filter(p=>g.snapshot(r,p).canGuess);
  assert.equal(agents.length,2);
  for(const p of agents){
    app.codenames.sessions.set(p.token,{code:r.code,id:p.id});
    const s=io('http://127.0.0.1:'+app.server.address().port+'/codenames',{
      transports:['websocket'],auth:{token:p.token},autoConnect:false,forceNew:true,
    });
    const ready=once(s,'state');
    s.connect();
    const [state]=await ready;
    assert.equal(state.privateKey,null);
    assert.equal(state.room.keys,undefined);
    clients.push(s);
  }
  const errors=[];
  const rejected=new Promise(resolve=>{
    for(const s of clients)s.on('errorMessage',m=>{errors.push(m);resolve(m);});
  });
  const {revision,deadline}=r;
  const packet={event:'guess',data:{index:r.keys[r.team].indexOf(r.team)},revision};
  clients[0].emit('command',packet);
  clients[0].emit('command',packet);
  clients[1].emit('command',packet);
  await rejected;
  for(let i=0;i<100&&errors.length<2;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(errors.length,2);
  assert.equal(r.revision,revision+1);
  assert.equal(r.guesses,1);
  assert.equal(r.deadline,deadline);
  assert.equal(r.board.filter(b=>b.revealed).length,1);
  assert.equal(r.history.filter(e=>e.text.includes('désigne')).length,1);
});

test('Le journal des questions privées ne divulgue ni la question ni le vote individuel',()=>{
  const shot=require('./shot');
  const r=shot.createRoom('TEST2');
  for(const name of ['Alice','Bruno','Carole'])shot.addPlayer(r,name).ready=true;
  shot.command(r,r.players[0],'start',{});
  const reader=r.players.find(p=>p.id===r.reader);
  const [target,observer]=r.players.filter(p=>p!==reader);
  shot.command(r,reader,'pick',{id:target.id});
  shot.command(r,target,'vote',{drink:true,round:r.round});
  const view=shot.snapshot(r,observer);
  assert.equal(view.question,null);
  assert.ok(!JSON.stringify(view.room.history).includes(r.question));
  assert.equal(view.room.history.at(-1).actorId,null);
  assert.equal(view.room.history.at(-1).text,'Une réponse a été enregistrée.');
});
