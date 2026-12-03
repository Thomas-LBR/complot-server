const AVATARS=['robot','ninja','fox','cat','ghost','wizard','pirate','cowboy','alien','knight','astronaut','dragon'];
const COLORS=['mint','pink','gold','blue','violet','coral'];
function normalizeSkin(s){return {avatar:AVATARS.includes(s?.avatar)?s.avatar:'robot',color:COLORS.includes(s?.color)?s.color:'mint'}}
function changeSkin(r,p,s){if(r.phase!=='waiting')throw Error('Changez de skin depuis le salon, avant la partie.');if(!s||!AVATARS.includes(s.avatar)||!COLORS.includes(s.color))throw Error('Skin inconnu.');p.skin=normalizeSkin(s)}
module.exports={normalizeSkin,changeSkin};
