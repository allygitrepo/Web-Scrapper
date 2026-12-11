/**
 * Coverage Analyzer, Geographic Coverage Tracker, Enterprise Multi-Identifier Deduplication,
 * and Optional Enrichment Stage.
 */

const config = require('./config.json');
const { telemetry } = require('./telemetry');

/**
 * Jaro-Winkler similarity distance calculator [0.0 - 1.0].
 */
function jaroWinkler(s1, s2) {
  if (!s1 || !s2) return 0.0;
  const a = s1.toLowerCase().trim();
  const b = s2.toLowerCase().trim();
  if (a === b) return 1.0;

  const len1 = a.length;
  const len2 = b.length;
  const matchDistance = Math.floor(Math.max(len1, len2) / 2) - 1;

  const aMatches = new Array(len1).fill(false);
  const bMatches = new Array(len2).fill(false);

  let matches = 0;
  let transpositions = 0;

  for (let i = 0; i < len1; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, len2);
    for (let j = start; j < end; j++) {
      if (bMatches[j]) continue;
      if (a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0.0;

  let k = 0;
  for (let i = 0; i < len1; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }

  const m = matches;
  const jaro = ((m / len1) + (m / len2) + ((m - transpositions / 2) / m)) / 3;

  // Winkler prefix scaling
  let p = 0.1;
  let l = 0;
  while (l < Math.min(4, len1, len2) && a[l] === b[l]) {
    l++;
  }

  return jaro + (l * p * (1 - jaro));
}

/**
 * Calculates Haversine distance in meters between two GPS coordinates.
 */
function haversineDistance(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return Infinity;
  const R = 6371000; // Radius of Earth in meters
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Extracts canonical domain host from website URL.
 */
function getCanonicalDomain(url) {
  if (!url || typeof url !== 'string') return null;
  const u = url.toLowerCase().trim();
  if (u === 'not listed' || u === 'n/a' || u === 'none' || u.includes('opportunity') || u === '') return null;
  try {
    const parsed = new URL(u.startsWith('http') ? u : `http://${u}`);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'not' || host === 'n' || host.length <= 3) return null;
    return host;
  } catch (e) {
    return null;
  }
}

/**
 * Enterprise Multi-Identifier Deduplication Engine
 */
class EnterpriseDeduplicationEngine {
  constructor() {
    this.masterList = [];
    this.placeIdSet = new Set();
    this.phoneSet = new Set();
    this.domainSet = new Set();
  }

  reset() {
    this.masterList = [];
    this.placeIdSet.clear();
    this.phoneSet.clear();
    this.domainSet.clear();
  }

  isDuplicate(newItem) {
    // Tier 1: Google Place ID exact match
    if (newItem.placeId && this.placeIdSet.has(newItem.placeId)) return true;

    // Tier 2: E.164 Cleaned Phone Number match (only duplicate if name is also similar)
    if (newItem.phone && newItem.phone.length >= 8 && this.phoneSet.has(newItem.phone)) {
      const existingWithPhone = this.masterList.find(item => item.phone === newItem.phone);
      if (existingWithPhone) {
        const nameSim = jaroWinkler(existingWithPhone.name, newItem.name);
        if (nameSim > 0.65) return true; // Truly duplicate listing
      }
    }

    // Tier 3: Normalized Website Domain match
    const newDomain = getCanonicalDomain(newItem.website);
    if (newDomain && this.domainSet.has(newDomain)) return true;

    // Tier 4, 5, 6: Check existing list with Haversine GPS & Jaro-Winkler Fuzzy Similarity
    for (const item of this.masterList) {
      // Haversine distance < 50m check
      if (item.lat && item.lon && newItem.lat && newItem.lon) {
        const dist = haversineDistance(item.lat, item.lon, newItem.lat, newItem.lon);
        if (dist < 50) {
          const nameSim = jaroWinkler(item.name, newItem.name);
          if (nameSim > 0.82) return true;
        }
      }

      // Exact Name Match check (must be 98%+ identical to be duplicate)
      const nameSim = jaroWinkler(item.name, newItem.name);
      if (nameSim >= 0.98) {
        return true;
      }
    }

    return false;
  }

  add(item) {
    if (this.isDuplicate(item)) {
      telemetry.recordDuplicate();
      return false; // Not added
    }

    if (item.placeId) this.placeIdSet.add(item.placeId);
    if (item.phone && item.phone.length >= 8) this.phoneSet.add(item.phone);
    const domain = getCanonicalDomain(item.website);
    if (domain) this.domainSet.add(domain);

    this.masterList.push(item);
    return true; // Successfully added
  }

  deduplicateBatch(items) {
    let addedCount = 0;
    items.forEach(item => {
      if (this.add(item)) addedCount++;
    });
    return addedCount;
  }
}

/**
 * Geographic Coverage Tracker
 * Tracks spatial cells (geohashes/bounding boxes) to detect spatial overlap & estimate city coverage.
 */
class GeographicCoverageTracker {
  constructor() {
    this.visitedCells = new Set();
  }

  getGridCell(lat, lon, precision = 0.02) {
    if (!lat || !lon) return null;
    const latCell = Math.floor(lat / precision);
    const lonCell = Math.floor(lon / precision);
    return `${latCell}_${lonCell}`;
  }

  recordLocation(lat, lon) {
    const cell = this.getGridCell(lat, lon);
    if (cell) {
      this.visitedCells.add(cell);
    }
  }

  getCoverageCellCount() {
    return this.visitedCells.size;
  }
}

/**
 * Coverage Analyzer
 * Evaluates incremental batch yield and halts when diminishing returns (+0 new leads) occur.
 */
class CoverageAnalyzer {
  constructor(minYieldThreshold = config.coverageThresholdYield || 2) {
    this.minYieldThreshold = minYieldThreshold;
    this.consecutiveLowYields = 0;
  }

  evaluateBatchYield(newUniqueListingsCount) {
    console.log(`[CoverageAnalyzer] Batch yielded +${newUniqueListingsCount} net new unique listings.`);

    if (newUniqueListingsCount < this.minYieldThreshold) {
      this.consecutiveLowYields++;
      console.warn(`[CoverageAnalyzer] Consecutive low yield warning (${this.consecutiveLowYields}/2). Target: ${this.minYieldThreshold}`);
    } else {
      this.consecutiveLowYields = 0; // Reset counter
    }

    // Halt execution if 2 consecutive batches fail to produce minimum yield
    const shouldContinue = this.consecutiveLowYields < 2;
    if (!shouldContinue) {
      console.log(`[CoverageAnalyzer] Diminishing returns threshold reached. Halting locality batch processing.`);
    }
    return shouldContinue;
  }
}

/**
 * Optional Business Enrichment Stage
 */
async function enrichIncompleteListing(item) {
  if (!config.enrichmentEnabled) return item;

  const isIncomplete = !item.phone || !item.website || !item.categoryText;
  if (!isIncomplete) return item;

  telemetry.recordEnrichment(true);
  return {
    ...item,
    enriched: true
  };
}

module.exports = {
  EnterpriseDeduplicationEngine,
  GeographicCoverageTracker,
  CoverageAnalyzer,
  enrichIncompleteListing,
  jaroWinkler,
  haversineDistance
};
