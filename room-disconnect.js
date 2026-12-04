const timersByServer = new WeakMap();
const present = player => !!player?.connected && player.awaySince == null;

function createDisconnectHandler({ server, rooms, publish, advance, hostKey = 'hostId', graceMs = 20_000 }) {
  let timers = timersByServer.get(server);
  if (!timers) {
    timers = new Map();
    timersByServer.set(server, timers);
    server.once('close', () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    });
  }

  function cancel(player) {
    clearTimeout(timers.get(player));
    timers.delete(player);
    delete player.awaySince;
  }

  function update({ r: room, p: player }, away) {
    if (away && player.awaySince == null) {
      player.awaySince = Date.now();
      const timer = setTimeout(() => {
        timers.delete(player);
        if (rooms.get(room.code) === room && room.players.includes(player)) publish(room);
      }, graceMs);
      timer.unref();
      timers.set(player, timer);
    } else if (!away) cancel(player);

    if (!room.players.some(candidate => candidate.id === room[hostKey] && present(candidate))) {
      room[hostKey] = room.players.find(present)?.id || room[hostKey];
    }
    publish(room);
  }

  return {
    cancel,
    presence(context, away) {
      if (typeof away === 'boolean' && away !== (context.p.awaySince != null)) update(context, away);
    },
    disconnect(context) {
      context.p.connected = false;
      update(context, true);
    },
    advance(room) {
      if (!room.players.some(present)) return;
      const now = Date.now();
      const away = player => player?.awaySince != null && now - player.awaySince >= graceMs;
      for (let i = 0; i < 80 && advance(room, away); i++);
    },
  };
}

module.exports = { createDisconnectHandler, present };
