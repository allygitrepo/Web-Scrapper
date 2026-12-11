const fs = require('fs');
const path = require('path');
const config = require('./config.json');

const DB_FILE = path.join(__dirname, 'locality_yield_db.json');

class BusinessDensityLearningEngine {
  constructor() {
    this.db = this.loadDB();
  }

  loadDB() {
    try {
      if (fs.existsSync(DB_FILE)) {
        return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      }
    } catch (err) {
      console.warn(`[DensityLearning] Error loading yield DB: ${err.message}`);
    }
    return {};
  }

  saveDB() {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(this.db, null, 2), 'utf8');
    } catch (err) {
      console.error(`[DensityLearning] Error saving yield DB: ${err.message}`);
    }
  }

  getHistoricalYield(city, category, localityName) {
    const cityKey = city.toLowerCase().trim();
    const catKey = category.toLowerCase().trim();
    const locKey = localityName.toLowerCase().trim();

    if (this.db[cityKey] && this.db[cityKey][catKey] && this.db[cityKey][catKey][locKey]) {
      return this.db[cityKey][catKey][locKey].avgYield || 0;
    }
    return 0;
  }

  recordYield(city, category, localityName, newUniqueCount) {
    const cityKey = city.toLowerCase().trim();
    const catKey = category.toLowerCase().trim();
    const locKey = localityName.toLowerCase().trim();

    if (!this.db[cityKey]) this.db[cityKey] = {};
    if (!this.db[cityKey][catKey]) this.db[cityKey][catKey] = {};

    const rec = this.db[cityKey][catKey][locKey] || { searches: 0, totalYield: 0, avgYield: 0 };
    rec.searches += 1;
    rec.totalYield += newUniqueCount;
    rec.avgYield = parseFloat((rec.totalYield / rec.searches).toFixed(1));

    this.db[cityKey][catKey][locKey] = rec;
    this.saveDB();
    console.log(`[DensityLearning] Recorded yield for '${localityName}' (${category} in ${city}): +${newUniqueCount} (New Avg: ${rec.avgYield})`);
  }

  /**
   * Ranks localities using feature normalization and weighted scoring.
   */
  rankLocalities(localities, city, category) {
    if (!localities || localities.length === 0) return [];

    const weights = config.rankingWeights || {
      centrality: 0.25,
      commercialDensity: 0.35,
      historicalYield: 0.30,
      searchImportance: 0.10
    };

    // Calculate raw scores
    const scored = localities.map((loc, idx) => {
      const histYield = this.getHistoricalYield(city, category, loc.name);
      
      // Heuristic centrality (index order is used as proxy)
      const rawCentrality = 1.0 / (idx + 1);
      
      // Commercial density proxy based on type
      let rawDensity = 0.5;
      const type = (loc.type || '').toLowerCase();
      if (type.includes('commercial') || type.includes('retail') || type.includes('market')) rawDensity = 1.0;
      else if (type.includes('industrial') || type.includes('business')) rawDensity = 0.8;
      else if (type.includes('suburb') || type.includes('district')) rawDensity = 0.6;

      const rawSearchImp = loc.name.length > 5 ? 0.8 : 0.4;

      return {
        ...loc,
        rawCentrality,
        rawDensity,
        histYield,
        rawSearchImp
      };
    });

    // Normalize features [0.0 - 1.0]
    const maxYield = Math.max(...scored.map(s => s.histYield), 1);
    const maxCent = Math.max(...scored.map(s => s.rawCentrality), 1);

    const ranked = scored.map(item => {
      const normCentrality = item.rawCentrality / maxCent;
      const normDensity = item.rawDensity;
      const normYield = item.histYield / maxYield;
      const normSearchImp = item.rawSearchImp;

      const score = (
        weights.centrality * normCentrality +
        weights.commercialDensity * normDensity +
        weights.historicalYield * normYield +
        weights.searchImportance * normSearchImp
      );

      return {
        ...item,
        score: parseFloat(score.toFixed(4))
      };
    });

    // Sort descending by normalized final score
    ranked.sort((a, b) => b.score - a.score);

    console.log(`[DensityLearning] Ranked ${ranked.length} localities for '${category}' in '${city}'. Top: '${ranked[0]?.name}' (Score: ${ranked[0]?.score})`);
    return ranked;
  }
}

const densityLearningEngine = new BusinessDensityLearningEngine();
module.exports = {
  BusinessDensityLearningEngine,
  densityLearningEngine
};
