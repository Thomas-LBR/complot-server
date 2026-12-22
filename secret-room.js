const {randomBytes}=require('node:crypto');
const {createDisconnectHandler}=require('./room-disconnect');
const {normalizeSkin,changeSkin}=require('./skins');
const need=(ok,msg)=>{if(!ok)throw Error(msg)};
function attachSecretGame(io, reconnectGraceMs, {namespace,maxPlayers=20,createRoom,addPlayer,finish,advanceAbsent,snapshot,command,acceptRevision,expire}){const ns=io.of(namespace),rooms=new Map(),sessions=new Map();const publish=r=>{
   expire?.(r);
   departures.advance(r);
   deadlines?.schedule(r);
   for(const p of r.players)if(p.connected)ns.to(p.socketId).emit('state',snapshot(r,p));};
 const deadlines=expire && require('./phase-deadlines').deadlines(io.httpServer,rooms,publish,expire);
 const departures = createDisconnectHandler({ server:io.httpServer, rooms, publish, graceMs:reconnectGraceMs, advance:advanceAbsent });
 ns.on('connection',s=>{let session=sessions.get(s.handshake.auth?.token);const context=()=>{const r=session&&rooms.get(session.code),p=r?.players.find(p=>p.id===session.id);return p&&p.socketId===s.id?{r,p}:null;};
 if(session){const r=rooms.get(session.code),p=r?.players.find(p=>p.id===session.id);if(p){departures.cancel(p);const old=ns.sockets.get(p.socketId);p.socketId=s.id;p.connected=true;old?.disconnect(true);s.emit('session',p.token);publish(r);}else{session=null;s.emit('expired');}}else if(s.handshake.auth?.token)s.emit('expired');
 let last=0;s.on('command',(packet={})=>{try{need(packet&&typeof packet==='object'&&!Array.isArray(packet),'Commande invalide.');const {event,data={},revision}=packet;need(typeof event==='string'&&data&&typeof data==='object'&&!Array.isArray(data),'Commande invalide.');need(Date.now()-last>=70,'Un instant…');last=Date.now();const ctx=context();
 if(event==='create'||event==='join'){need(!ctx,'Quittez votre salle actuelle.');const name=String(data.name||'').trim().slice(0,20);need(name,'Choisissez un nom.');if(namespace==='/salon' && event==='join' && io.joinSelectedGame(s,data,name)) return;
 let r;if(event==='create'){need(rooms.size<300,'Le serveur est complet.');let code;do{code=randomBytes(3).toString('hex').slice(0,5).toUpperCase();}while(io.roomCodeTaken?.(code) ?? rooms.has(code));r=createRoom(code);rooms.set(code,r);}else{r=rooms.get(String(data.code||'').trim().toUpperCase());need(r&&r.phase==='waiting','Salle introuvable ou partie déjà commencée.');need(r.players.length<maxPlayers,'Salle complète.');need(!r.players.some(p=>p.name.toLowerCase()===name.toLowerCase()),'Ce nom est déjà pris.');}const p=addPlayer(r,name);p.skin=normalizeSkin(data.skin);p.socketId=s.id;session={code:r.code,id:p.id};sessions.set(p.token,session);r.revision++;s.emit('session',p.token);publish(r);return;}
 need(ctx,'Rejoignez une salle.');const {r,p}=ctx;
 const receivedAt=Date.now();
 if(expire?.(r,receivedAt)) {
   publish(r);
   if(event!=='sync') s.emit('errorMessage','Temps écoulé. La phase a changé.');
   return;
 }
 if(event==='skin'){changeSkin(r,p,data.skin);publish(r);return;}if(event==='sync'){publish(r);return;}need((namespace==='/shot'&&event==='vote'&&data.round===r.round)||revision===r.revision||acceptRevision?.(r,event,data,revision),'La table a changé. Réessayez avec son nouvel état.');
 if(event==='leave'){sessions.delete(p.token);r.players=r.players.filter(q=>q!==p);session=null;s.emit('left');if(r.phase==='playing')finish(r,null,p.name+' a quitté : mission interrompue.');if(r.hostId===p.id)r.hostId=r.players.find(p=>p.connected)?.id||r.players[0]?.id||null;r.revision++;if(!r.players.length){deadlines?.cancel(r);rooms.delete(r.code);}else publish(r);return;}
 if(event==='remove'){need(p.id===r.hostId,'Action réservée à l’hôte.');const q=r.players.find(q=>q.id===data.id);need(q&&q.id!==p.id,'Choisissez un autre joueur.');sessions.delete(q.token);ns.to(q.socketId).emit('left');q.socketId=null;q.connected=false;r.players=r.players.filter(p=>p!==q);if(r.phase==='playing')finish(r,null,q.name+' a été retiré : manche interrompue. Relancez depuis cette salle.');}else command(r,p,event,data,receivedAt);r.revision++;publish(r);
 }catch(e){s.emit('errorMessage',e.message);const ctx=context();if(ctx)s.emit('state',snapshot(ctx.r,ctx.p));}});
 s.on('presence',away=>{const ctx=context();if(ctx)departures.presence(ctx,away);});s.on('disconnect',()=>{const ctx=context();if(ctx)departures.disconnect(ctx);});
 });
 const timer=setInterval(()=>{for(const r of rooms.values()){if(r.players.some(p=>p.connected))r.emptySince=null;else if(!r.emptySince)r.emptySince=Date.now();else if(Date.now()-r.emptySince>3600000){r.players.forEach(p=>sessions.delete(p.token));deadlines?.cancel(r);rooms.delete(r.code);}}},60000);timer.unref();io.httpServer?.on('close',()=>clearInterval(timer));return {rooms,sessions,cancelDeadline:deadlines?.cancel};
}

module.exports={attachSecretGame};
