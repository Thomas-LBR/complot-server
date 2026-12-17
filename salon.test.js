const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {io}=require('socket.io-client');
const {createGameServer}=require('./server');
const {createRoom,addPlayer,command}=require('./president');

function prepare(room){
  room.phase='playing';
  room.current=room.players[0].id;
  room.players.forEach((p,i)=>{p.hand=[{rank:i+5,id:20+i,suit:1}]});
}
function put(room,index,ids,event='play',rank=1){
  const p=room.players[index];
  p.hand.push(...ids.map(id=>({id,rank,suit:id})));
  command(room,p,event,{cards:ids});
}
function fixture(){
  const r=createRoom('TEST1');
  for(const name of ['A','B','C','D'])addPlayer(r,name);
  prepare(r);
  return r;
}
for(const sizes of [[1,3],[2,2],[1,1,2],[1,1,1,1],[3,1]]){
 test('Coupe '+sizes.join('+'),()=>{
   const r=fixture();
   let id=0;
   sizes.forEach((size,i)=>{
     const last=i===sizes.length-1;
     if(!last)assert.equal(r.current,r.players[i].id);
     put(r,last?3:i,Array.from({length:size},()=>id++),last?'cut':'play');
   });
   assert.equal(r.pile,null);
   assert.equal(r.current,r.players[3].id);
   assert.equal(r.cut.cards.length,4);
   assert.throws(()=>command(r,r.players[3],'cut',{cards:[23]}));
 });
}
test('Égalité, série interrompue, cartes étrangères, doublons, coupe incomplète ou hors phase',()=>{
 const r=fixture();
 put(r,0,[0]);put(r,1,[1]);
 assert.equal(r.current,r.players[2].id);
 assert.equal(r.pile.run.length,2);
 const p=r.players[3];
 p.hand.push({rank:1,id:2});
 for(const cards of [[2],[2,2],[2,3],[2,23],[23]])assert.throws(()=>command(r,p,'cut',{cards}));
 assert.throws(()=>put(r,2,[7,8],'play',2));
 assert.throws(()=>command(r,r.players[2],'play',{cards:[7]}),/ou rien/);
 command(r,r.players[2],'pass');
 put(r,3,[9],'play',2);
 assert.equal(r.pile.run.length,1);
 assert.throws(()=>command(r,p,'play',{cards:[2]}));
 r.phase='finished';
 assert.throws(()=>command(r,p,'cut',{cards:[2]}));
});
test('Coupe avec la dernière carte, suite puis classement',()=>{
 const r=fixture();
 put(r,0,[0,1,2]);
 r.players[2].hand=[];
 put(r,2,[3],'cut');
 assert.equal(r.current,r.players[3].id);
 r.players[3].hand=[];
 put(r,3,[4,5],'play',3);
 r.players[0].hand=[];
 put(r,0,[6,7],'play',3);
 assert.equal(r.phase,'finished');
 assert.equal(r.order.at(-1),r.players[1].id);
});
test('Salon commun, transfert, invitation, coupe simultanée et retour', {timeout:12000},async t=>{
 const app=createGameServer(),clients=[];
 app.server.listen(0,'127.0.0.1');
 await once(app.server,'listening');
 t.after(async()=>{clients.forEach(c=>c.disconnect());await app.close()});
 async function open(game='salon',token){
   const s=io('http://127.0.0.1:'+app.server.address().port+'/'+game,{transports:['websocket'],autoConnect:false,forceNew:true,auth:{token}});
   clients.push(s);
   const ready=once(s,token?'state':'connect');
   s.connect();await ready;return s;
 }
 const act=async(s,event,data,revision,expected='state')=>{
   const promise=once(s,expected);
   s.emit('command',{event,data,revision});
   return (await promise)[0];
 };
 const h=await open(), skin={avatar:'ghost',color:'pink'};
 const {room:{code}}=await act(h,'create',{name:'Thomas',skin});
 const g=await open(),sleep=await open(),session=once(sleep,'session');
 await act(g,'join',{code,name:'Lina'});
 await act(sleep,'join',{code,name:'Sam'});
 const [old]=await session;sleep.disconnect();
 const move=(s,game)=>s.timeout(1500).emitWithAck('switchGame',{game,code});
 assert.ok((await move(g,'skyjo')).error);
 const moves=[h,g].map(s=>once(s,'roomMoved'));
 assert.ok((await move(h,'president')).ok);
 const table=await Promise.all(moves.map(async m=>open('president',(await m)[0].token)));
 const late=await act(await open(),'join',{code,name:'Noé'},undefined,'roomMoved');
 table.push(await open('president',late.token));
 const r=app.president.rooms.get(code);
 assert.deepEqual(r.players[0].skin,skin);
 assert.equal(r.players.length,4);
 prepare(r);put(r,0,[0]);put(r,1,[1]);
 r.players[3].hand.push({rank:1,id:2},{rank:1,id:3});
 const rev=r.revision;
 const updates=table.map(async s=>{
   let state;
   do { [state]=await once(s,'state'); } while(state.room.revision<=rev);
   return [state];
 });
 const packet={event:'cut',data:{cards:[2,3]},revision:rev};
 table[2].emit('command',packet);
 for(const [state] of await Promise.all(updates)){
   assert.equal(state.room.current,r.players[3].id);
   assert.equal(state.room.cut.cards.length,4);
   assert.equal(state.room.pile,null);
   assert.ok(!state.room.players.some(p=>p.hand||p.token));
 }
 assert.match(await act(table[0],'cut',packet.data,rev,'errorMessage'),/changé/);
 assert.equal(r.revision,rev+1);
 assert.ok((await move(table[0],'salon')).error);
 r.phase='finished';
 const back=once(table[0],'roomMoved');
 assert.ok((await move(table[0],'salon')).ok);
 const host=await open('salon',(await back)[0].token);
 assert.equal(app.salon.rooms.get(code).players.length,4);
 assert.ok((await move(host,'skyjo')).ok);
 const offline=io('http://127.0.0.1:'+app.server.address().port+'/salon',{auth:{token:old},transports:['websocket']});
 clients.push(offline);
 const [redirect]=await once(offline,'roomMoved');
 assert.equal(redirect.game,'skyjo');
 await open('skyjo',redirect.token);
 assert.equal(app.skyjo.rooms.get(code).players[2].connected,true);
});

