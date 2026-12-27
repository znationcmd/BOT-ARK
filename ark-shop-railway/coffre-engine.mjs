// Adapted from repository src/coffre-engine.mjs. Staging is not delivery.
export async function redeemGift({playerId,giftId,store,cluster,delivery}) {
  if(!playerId||!giftId)throw Error('Missing identity');
  const gift=await store.getEligibleGift(playerId,giftId);
  if(!gift)return {status:'unavailable'};
  const maps=await cluster.findOnlinePlayer(playerId);
  if(!maps.complete||maps.matches.length!==1)return {status:'location_unconfirmed'};
  const map=maps.matches[0];
  if(!await delivery.isCompatible(gift,map))return {status:'incompatible'};
  const reservation=await store.reserveOnce({playerId,giftId,mapId:map.id});
  if(!reservation)return {status:'already_reserved_or_claimed'};
  try{
    const current=await cluster.findOnlinePlayer(playerId);
    if(!current.complete||current.matches.length!==1||current.matches[0].id!==map.id){
      await store.releaseUnsent(reservation.id);
      return {status:'location_changed'};
    }
    const result=await delivery.send({gift,playerId,map,idempotencyKey:reservation.id});
    if(result.queued===true)return {status:'awaiting_game_claim',map:map.id};
    if(result.confirmed===true){await store.markDelivered(reservation.id,result.receipt);return {status:'delivered',map:map.id};}
    await store.markUncertain(reservation.id);
    return {status:'verification_required'};
  }catch{await store.markUncertain(reservation.id);return {status:'verification_required'};}
}
