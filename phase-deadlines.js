// One timeout per timed room. Reconnects and guesses never extend the phase.
function deadlines(server, rooms, publish, expire) {
  const timers=new Map();
  function cancel(room) {
    clearTimeout(timers.get(room)?.timer);
    timers.delete(room);
  }
  function schedule(room) {
    const at=room.deadline;
    if(timers.get(room)?.at===at) return;
    cancel(room);
    if(!at||room.phase!=='playing'||rooms.get(room.code)!==room) return;
    const timer=setTimeout(()=>{
      timers.delete(room);
      if(rooms.get(room.code)!==room) return;
      if(expire(room)) publish(room);
      else schedule(room);
    },Math.max(1,at-Date.now()));
    timer.unref();
    timers.set(room,{timer,at});
  }
  server.once('close',()=>{for(const r of timers.keys()) cancel(r);});
  return {schedule,cancel};
}
module.exports={deadlines};
