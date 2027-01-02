'use strict';
// Official CMD EXTINCTION killfeed destination channels, not image/message IDs.
// Logos are fixed assets and must not be overwritten by customer settings.
const MAP_CHANNELS=Object.freeze({
 ASTRAEOS:'1588828121325371412',
 RAGNAROK:'1588828205249200338',
 DRAGONTOPIA:'1588828324560371763'
});
function channelId(map){return MAP_CHANNELS[String(map||'').trim().toUpperCase()]||null;}
module.exports={MAP_CHANNELS,channelId};
