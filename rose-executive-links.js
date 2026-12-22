(function(){
'use strict';
// Shared-album and iCloud file links grant access to whoever holds them, so no form saves or sends one.
// An ordinary @icloud.com email address grants nothing and is allowed.
const email=/(?<![\w.+\/-])[\w.+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}(?![\w\/#?-])/gi;
const bearer=/icloud\.com|icloud-content\.com|share\.icloud/i;
const has=value=>bearer.test(String(value??'').replace(email,' '));
const refuse=(...values)=>{if(values.some(has))throw Error('Remove the iCloud link. Describe the photo instead; album links are never saved here.')};
window.RoseAlbumLinks=Object.freeze({has,refuse});
})();
