'use strict';
const {createHash}=require('node:crypto');
function verifyBackup(bytes,manifest,scope){if(!Buffer.isBuffer(bytes)||!bytes.length||!manifest||!scope.guildId||!scope.serverId||manifest.guildId!==scope.guildId||manifest.serverId!==scope.serverId||manifest.size!==bytes.length||manifest.sha256!==createHash('sha256').update(bytes).digest('hex'))throw Error('Backup integrity or scope mismatch');return {guildId:scope.guildId,serverId:scope.serverId,backupId:manifest.id,status:'verified_for_restore'};}
module.exports={verifyBackup};
