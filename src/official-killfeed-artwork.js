'use strict';
// Official CMD EXTINCTION killfeed artwork. IDs are Discord message IDs, not channel IDs.
// This mapping is intentionally immutable through the customer dashboard.
const MAP_ARTWORK=Object.freeze({
 ASTRAEOS:'1588828121325371412',
 RAGNAROK:'1588828205249200338',
 DRAGONTOPIA:'1588828324560371763'
});
function artworkId(map){return MAP_ARTWORK[String(map||'').trim().toUpperCase()]||null;}
module.exports={MAP_ARTWORK,artworkId};
