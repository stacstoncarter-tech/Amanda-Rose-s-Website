'use strict';
// The only place for platform limits. All values are general knowledge or secondary sources, NOT checked
// against the platforms' current documentation. See PLATFORM_REQUIREMENTS.md before relying on any.
//   maxCaption: longest whole caption, disclosure and link included.
//   countAs:    'utf16' (JavaScript length) or 'codepoint'. utf16 never counts fewer, so it is the safe default.
//   visible:    characters assumed to show before the platform folds the text. The disclosure must fit.
const unverified = limits => Object.freeze({ ...limits, verified: false });
module.exports = Object.freeze({
  instagram: unverified({ maxCaption: 2200, countAs: 'utf16', visible: 125 }),
  facebook: unverified({ maxCaption: 63206, countAs: 'utf16', visible: 125 }),
  pinterest: unverified({ maxCaption: 500, countAs: 'utf16', visible: 50 }),
  tiktok: unverified({ maxCaption: 2200, countAs: 'utf16', visible: 55 })
});
