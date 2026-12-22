'use strict';
// Live publication status -> the exact post an administrator would authorize, or the reasons it is refused.
// Nothing here is supplied by the caller except the campaign ID and platform.
const { createHash } = require('node:crypto');
const { URL } = require('node:url');
const PLATFORMS = require('./platforms.cjs');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const SHOPMY = /^https:\/\/([a-z0-9-]+\.)?shopmy\.us\/\S+$/i;
// Always applied: the gate only accepts campaign artwork made from a likeness reference, and the status
// does not say how it was made, so every image is labelled.
const DISCLOSURE = 'Amanda may earn a commission. AI-generated image.';
const ALT_TEXT = 'AI-generated product image';

const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const count = (text, unit) => (unit === 'codepoint' ? [...text].length : text.length);
const isUuid = value => typeof value === 'string' && UUID.test(value);
const isPlatform = value => typeof value === 'string' && Object.hasOwn(PLATFORMS, value);

function reviewedLink(value) {
  if (typeof value !== 'string' || value.length > 2000 || !SHOPMY.test(value) || /\p{C}/u.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /^([a-z0-9-]+\.)?shopmy\.us$/.test(url.host) && !url.username && !url.password;
  } catch { return false; }
}

// Screens for wording that suggests Amanda used the product. A screen is not proof: the administrator still
// reads the exact text. It refuses some harmless captions on purpose.
const USE = '(?:us(?:e|es|ed|ing)|wear(?:s|ing)?|wore|worn|tr(?:y|ies|ied|ying)|test(?:s|ed|ing)?|lov(?:e|es|ed|ing)|ador(?:e|es|ed)|own(?:s|ed)?|bought|swears?|obsessed|recommends?|enjoy(?:s|ed)?|reach(?:es)? for|relies|rely|can\'t live)';
const CLAIMS = [
  new RegExp(`\\b(?:i|i've|i'm|we|we've|we're|she|she's|amanda(?: rose)?(?:'s| has| is)?)\\b[^.!?\\n]{0,40}?\\b${USE}\\b`, 'iu'),
  /\b(?:my|our|her|amanda's|amanda rose's)\b[^.!?\n]{0,25}\b(?:favou?rites?|fave|go-to|must-have|routine|holy grail|closet|skin|hair|staple|pick|experience|review)\b/iu,
  /\b(?:worked|works|perfect) for (?:me|us|her|amanda)\b/iu,
  new RegExp(`\\b(?:${USE}|approved|worn|tested|loved) by amanda\\b`, 'iu'),
  /\bamanda[ -](?:tested|approved|loved)\b/iu
];
const OTHER_LINK = /[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|us|co|shop|store|io|ly|me|app|link|gl|be|tv|info|biz|ee|page|site|online)\b/iu;

function captionErrors(caption, link, status) {
  if (typeof caption !== 'string' || !caption.trim()) return ['caption_missing'];
  const errors = [];
  // Control, direction-changing and invisible characters could hide or reorder the disclosure.
  if (/[^\P{Cc}\n]|[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]|\p{Cs}|[\u2028\u2029]/u.test(caption)) errors.push('caption_unsafe_characters');
  const plain = caption.normalize('NFKC').replace(/[\u200c\u200d\ufe0f]/g, '').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[^\S\n]+/g, ' ');
  if (CLAIMS.some(pattern => pattern.test(plain))) errors.push('caption_implies_personal_use');
  const others = plain.split(/\s+/).filter(word => word.replace(/^[("']+|[)"',.!?]+$/g, '') !== link).join(' ');
  if (OTHER_LINK.test(others)) errors.push('caption_has_unreviewed_link');
  if (/(^|[^\w])@\w/u.test(plain)) errors.push('caption_tags_an_account');
  const secrets = [status.preview.artwork_path, status.preview.artwork_asset, status.review.evidence, status.publication?.public_path];
  if (secrets.some(s => typeof s === 'string' && s.trim() && caption.includes(s.trim()))) errors.push('caption_has_private_details');
  return errors;
}

// Reads only the documented fields of rose_exec_publication_status. Anything missing or odd is refused.
function gateError(status, campaignId) {
  if (!status || typeof status !== 'object' || status.campaign_id !== campaignId) return 'status_invalid';
  if (status.releasable !== true || status.ready !== true || status.approved !== true) return 'not_releasable';
  if (!Array.isArray(status.release_blockers) || status.release_blockers.length) return 'not_releasable';
  if (typeof status.fingerprint !== 'string' || !HASH.test(status.fingerprint)) return 'status_invalid';
  const review = status.review;
  if (review?.decision !== 'approved' || review.matches !== true || typeof review.created_at !== 'string' || !review.created_at) return 'not_releasable';
  if (!status.preview || typeof status.preview !== 'object') return 'status_invalid';
  return null;
}

// Returns { payload, contentDigest, length, limit } or { errors }.
function compose(status, campaignId, platform) {
  if (!isUuid(campaignId)) return { errors: ['campaign_invalid'] };
  if (!isPlatform(platform)) return { errors: ['platform_unsupported'] };
  const closed = gateError(status, campaignId);
  if (closed) return { errors: [closed] };
  const { caption, affiliate_url: link } = status.preview;
  if (!reviewedLink(link)) return { errors: ['link_not_reviewed_shopmy'] };
  const errors = captionErrors(caption, link, status);
  if (errors.length) return { errors };

  const limits = PLATFORMS[platform];
  const text = `${DISCLOSURE}\n\n${caption.trim()}\n\nAffiliate link: ${link}`;
  const length = count(text, limits.countAs);
  if (count(DISCLOSURE, limits.countAs) > limits.visible) return { errors: ['disclosure_would_be_folded'] };
  // Reviewed wording is never shortened: a cut could remove a qualification. A shorter caption needs a new review.
  if (length > limits.maxCaption) return { errors: ['caption_too_long'], overBy: length - limits.maxCaption };
  const payload = Object.freeze({ platform, text, link, image: 'approved-campaign-artwork', altText: ALT_TEXT,
    affiliate: true, aiGeneratedImage: true });
  // The campaign fingerprint covers the artwork and evidence; the review time makes a repeated review a new one.
  const contentDigest = sha(['social-dry-run-1', campaignId, status.fingerprint, status.review.created_at, payload]);
  return { payload, contentDigest, length, limit: limits.maxCaption, limitsVerified: limits.verified };
}

module.exports = { DISCLOSURE, compose, count, isPlatform, isUuid, sha };
