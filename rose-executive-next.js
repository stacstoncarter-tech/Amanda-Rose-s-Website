(function(){
'use strict';
// What each campaign step still needs, in plain words. Only explains: the database decides what is reviewable,
// ready or live. Used by Creative Production and Executive Command Center, so both always say the same.
const people={none:'No person is shown',amanda:'Amanda is shown',children:'Only children are shown, no adult',adults:'Another adult is shown, without Amanda',amanda_adults:'Amanda and another adult are shown'};
// Amanda is not in the picture, so there is no likeness to authorize.
const withoutAmanda=people=>['none','children','adults'].includes(people),withAdults=people=>people==='adults'||people==='amanda_adults';
// The rule the publication gate uses for notes: 20 readable characters, 10 of them letters or digits.
const blanks=/[\s\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0f\uffa0\ufff0-\ufff8]+/g;
const readable=value=>{const t=String(value??'').replace(blanks,' ').trim();return [...t].length>=20&&(t.match(/[\p{L}\p{N}]/gu)||[]).length>=10};
const stale=(a,c)=>Date.parse(a.source_revision)!==Date.parse(c.product?.source_updated_at);
// Why this artwork cannot be attached or reviewed as it is, or ''. Without the correction feature (an older
// database, whose records have no "people") a note cannot be changed, so the way out is another import.
function artworkProblem(a,assets,approved=false){
 const newer='people' in a,again=newer?'Open it and correct the note.':'Import the image again with a fuller note.';
 if(!readable(a.source_note))return 'The note saved with this artwork is too short to count as evidence. '+again;
 if(!a.image_type)return 'Open this artwork and record how it was made (the image type).';
 if(withoutAmanda(a.people))return '';
 const r=assets.find(x=>x.id===a.reference_id);
 if(!a.reference_id)return 'This artwork has no likeness reference. Open it and choose the authorized reference, or record that no person is shown.';
 if(!r)return assets.length<500?'The likeness reference of this artwork was not found. Open it and choose another.':'';
 if(!readable(r.source_note))return 'The note saved with the likeness reference is too short to count as evidence. '+(newer?'Open the reference and correct its note.':'Save the reference again with a fuller note, then import the artwork again.');
 return r.disabled_at&&!approved?'The likeness reference of this artwork was disabled for new use. Open the artwork and choose another reference.':'';
}
const unavailable='The product expired, ended or was withdrawn, so this campaign cannot be reviewed or published. Correct the product in Shop Manager, then refresh.';
// state: done, todo (someone has to act now), problem (recorded, but it cannot be used), waiting (another step is first).
function explain(kind,{campaign:c,tasks,assets,gate}){
 const task=k=>tasks.find(t=>t.campaign_id===c.id&&t.kind===k),t=task(kind),done=t?.status==='done',say=(state,text)=>({state,text});
 const ok=k=>{const e=explain(k,{campaign:c,tasks,assets,gate});return e.state==='done'};
 if(kind==='creative'||kind==='copy')return done?say('done',''):say('waiting','Waiting for the scheduled worker to draft the '+(kind==='copy'?'caption':'creative brief')+', usually within five minutes.');
 if(kind==='affiliate'){
  if(!done)return say('todo','Save the ShopMy link under “ShopMy link” in Creative Production.');
  return readable(t.output?.evidence)?say('done',''):say('problem','The note saved with the ShopMy link is too short to count as evidence. Open the link and confirm it again under “ShopMy link” in Creative Production.');
 }
 if(kind==='image'){
  if(!assets)return done?say('done',''):say('todo','Import finished artwork in Creative Production, open it, compare it with the product, then attach it.');
  if(done){
   const a=assets.find(x=>x.id===t.output?.asset_id);
   const why=a?artworkProblem(a,assets,gate?.approved===true):assets.length<500?'The attached artwork was not found. Import it again.':'';if(why)return say('problem',why);
   if(!readable(t.output?.evidence))return say('problem','The review note saved when this artwork was attached is too short to count as evidence. Open the artwork and attach it again with a fuller note.');
   return gate?.state!=='unknown'&&gate?.missing?.includes('evidence')&&ok('affiliate')?say('problem','A stored file or record behind this artwork no longer matches. Open the artwork and its likeness reference. Import whichever does not load again.'):say('done','');
  }
  const own=assets.filter(a=>a.campaign_id===c.id),current=own.filter(a=>!stale(a,c));
  if(!own.length)return say('todo','No artwork has been imported yet. Import the finished image in Creative Production.');
  if(!current.length)return say('todo','The product changed after the artwork was made. Import artwork for the current product.');
  const usable=current.find(a=>!artworkProblem(a,assets));
  return say('todo',usable?'The artwork is imported but not attached yet. Under “Imported artwork” press “View private image”, compare it with the product, then press “Attach reviewed image to campaign”.':artworkProblem(current[0],assets));
 }
 if(kind==='quality'){
  if(gate?.approved===true)return say('done','');
  if(gate?.missing?.includes('product_unavailable'))return say('problem',unavailable);
  if(!['creative','copy','affiliate','image'].every(ok))return say('waiting','This comes after the steps above. Nothing is wrong here.');
  if(!gate||gate.state==='unknown')return say('waiting','Whether this campaign is ready for review could not be verified. Refresh and try again.');
  if(gate?.state==='rejected')return say('todo','The last combined review was a rejection. Correct what it names, then review again in Executive Command Center.');
  // Only the database decides that a review is possible. Any state not known here is never called ready.
  if(!['review_required','review_outdated'].includes(gate.state))return say('waiting','Not ready for the combined review yet. Executive Command Center lists what is still needed.');
  return say('todo','Ready for the separate combined review. In Executive Command Center open “Review exact campaign evidence”.');
 }
 if(gate?.publication?.state==='live')return say('done','');
 if(gate?.approved!==true)return say('waiting','Publishing is possible after the combined review is approved. Social posting is not built.');
 return gate.releasable===true?say('todo','Approved. An administrator can now press “Publish to website” in Executive Command Center. Social posting is not built.')
  :say('waiting',gate.state==='on_hold'?'Approved, but an administrator is holding this campaign.':'Approved. It can be published once the product itself is published and available in Shop Manager.');
}
const words={done:'Done',todo:'To do',problem:'Needs attention',waiting:'Waiting'};
window.RoseCampaignNext=Object.freeze({explain,artworkProblem,readable,stale,people,withoutAmanda,withAdults,words,unavailable});
})();
