// Only public log entries belong here. Never copy a command, hand or socket payload.
const clocks = new WeakMap();
function begin(room, now = Date.now()) {
  clocks.set(room, {startedAt:now, endedAt:null, round:room.round || 0,
    roundStartedAt:now, roundEndedAt:null, pausedMs:0});
}
function clock(room, now = Date.now()) {
  if (room.phase === 'waiting') {
    clocks.delete(room);
    return null;
  }
  if (!clocks.has(room)) begin(room, now);
  const c = clocks.get(room);
  if (room.round && c.round !== room.round) {
    if (c.endedAt != null) c.pausedMs += now-c.endedAt;
    Object.assign(c,{round:room.round, roundStartedAt:now, roundEndedAt:null, endedAt:null});
  }
  if (room.phase === 'finished') c.endedAt ??= now;
  if (room.stage === 'scores' || room.resolution?.last || c.endedAt != null) c.roundEndedAt ??= now;
  return {...c, serverNow:now};
}
function record(room, event) {
  const at = Date.now();
  const c = clock(room,at);
  const elapsed = c ? Math.max(0,(c.endedAt ?? at)-c.startedAt-c.pausedMs) : 0;
  const actor = room.players.find(p => event.text.startsWith((p.name ?? p.username)+' '));
  const actorId = event.actorId ?? actor?.id ?? null;
  return {...event,actorId,at,elapsed};
}
module.exports = {begin,clock,record};
