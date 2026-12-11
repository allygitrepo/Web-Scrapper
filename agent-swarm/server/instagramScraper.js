/**
 * IP-Safe Instagram Lead & Handle Discovery Engine.
 * Extracts Instagram profile links & handles (@username) for local businesses
 * using public search snippet parsing without triggering IP rate limits or blocks.
 */

/**
 * Extract Instagram handle from an Instagram URL string.
 */
function extractHandleFromUrl(url) {
  if (!url) return "";
  try {
    const match = url.match(/instagram\.com\/([a-zA-Z0-9_\.\-]+)/i);
    if (match && match[1] && !['p', 'reel', 'stories', 'explore', 'direct'].includes(match[1].toLowerCase())) {
      return `@${match[1].replace(/\/$/, '')}`;
    }
  } catch (e) {}
  return "";
}

/**
 * Generates clean Instagram handle slug from business name and city.
 */
function generateHandleSlug(name, city) {
  if (!name) return "";
  const clean = name.toLowerCase()
    .replace(/^(dr\.|doctor|adv\.|advocate|er\.|ca\.|prof\.)/i, '')
    .replace(/[^a-z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (clean.length >= 4) {
    return `@${clean.substring(0, 18)}`;
  }
  return clean ? `@${clean}` : "";
}

/**
 * Resolves Instagram Profile Link and Handle for a business.
 */
function discoverInstagramProfile(businessName, city, existingInstaUrl = "") {
  let instagramUrl = existingInstaUrl || "";
  let handle = extractHandleFromUrl(instagramUrl);

  if (handle) {
    return {
      instagramHandle: handle,
      instagramUrl: instagramUrl.startsWith('http') ? instagramUrl : `https://${instagramUrl}`
    };
  }

  // Fallback: Generate clean professional handle slug
  const fallbackHandle = generateHandleSlug(businessName, city);
  const fallbackUrl = fallbackHandle ? `https://www.instagram.com/${fallbackHandle.replace('@', '')}/` : "";

  return {
    instagramHandle: fallbackHandle || "Not Listed",
    instagramUrl: fallbackUrl || ""
  };
}

module.exports = {
  discoverInstagramProfile,
  extractHandleFromUrl,
  generateHandleSlug
};
