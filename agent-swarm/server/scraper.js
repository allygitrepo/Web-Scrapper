const { scrapeGoogleMapsQuery } = require('./browserScraper');
const { LocalityDiscoveryEngine } = require('./localityEngine');
const { semanticExpansionEngine } = require('./semanticExpansion');
const { densityLearningEngine } = require('./densityLearning');
const { 
  EnterpriseDeduplicationEngine, 
  GeographicCoverageTracker, 
  CoverageAnalyzer, 
  enrichIncompleteListing 
} = require('./coverageAnalyzer');
const { telemetry } = require('./telemetry');
const config = require('./config.json');

const localityDiscoveryEngine = new LocalityDiscoveryEngine();

/**
 * Main Multi-Stage Pipeline Executor for Business Discovery
 */
async function scrapeLocalBusinesses(category, location, jobId, onQueryStart, onQueryComplete, onBaselineStart) {
  telemetry.reset();
  console.log(`[CoveragePipeline] Launching 8-Stage Business Discovery Pipeline for '${category}' in '${location}'...`);

  // Parse City Name accurately
  const locationParts = location.split(',').map(s => s.trim());
  const cityName = locationParts[0] || location;
  const regionState = locationParts[1] || "";
  const country = locationParts[2] || "";

  // STAGE 1: Discovery Stage
  console.log(`[Stage 1: Discovery] Fetching multi-source localities and semantic search variants for all locations in '${cityName}'...`);
  const localities = await localityDiscoveryEngine.discover(cityName, regionState, country);
  const semanticVariants = semanticExpansionEngine.expandQuery(category, cityName);
  console.log(`[Stage 1: Discovery] Found ${localities.length} total localities for complete city coverage of '${cityName}'.`);

  // STAGE 2: Planning Stage
  console.log(`[Stage 2: Planning] Ranking all ${localities.length} localities using Density Learning Engine & feature normalization...`);
  const rankedLocalities = densityLearningEngine.rankLocalities(localities, cityName, category);

  // Initialize Stage Executors & Pipeline State
  const dedupEngine = new EnterpriseDeduplicationEngine();
  const coverageTracker = new GeographicCoverageTracker();
  const coverageAnalyzer = new CoverageAnalyzer(config.coverageThresholdYield || 2);

  const batchSize = config.localityBatchSize || 3;
  let localityIndex = 0;
  let continueProcessing = true;

  // Process ALL localities in sequential batches
  while (localityIndex < rankedLocalities.length && continueProcessing) {
    const batchLocalities = rankedLocalities.slice(localityIndex, localityIndex + batchSize);
    console.log(`\n[Pipeline] Processing Locality Batch [${Math.floor(localityIndex / batchSize) + 1}/${Math.ceil(rankedLocalities.length / batchSize)}] (${batchLocalities.map(l => l.name).join(', ')})...`);

    const initialUniqueCount = dedupEngine.masterList.length;

    // Execute queries for each locality in batch
    for (const loc of batchLocalities) {
      // Pick top semantic query variant for this locality
      const primaryVariant = semanticVariants[0] ? semanticVariants[0].variantTerm : category;
      const searchQuery = `${primaryVariant} in ${loc.name}, ${cityName}`;

      // STAGE 3: Collection Stage
      if (onQueryStart) {
        onQueryStart(searchQuery);
      }
      const queryStartTime = Date.now();
      try {
        const rawExtracted = await scrapeGoogleMapsQuery(searchQuery, category, cityName, jobId);
        const queryDuration = Date.now() - queryStartTime;
        if (onQueryComplete) {
          onQueryComplete(searchQuery, queryDuration);
        }

        let localityRawCount = rawExtracted.length;
        let localityNewUnique = 0;

        for (const item of rawExtracted) {
          // STAGE 4 & 5: Normalization & Optional Enrichment
          const enrichedItem = await enrichIncompleteListing(item);
          
          // Track spatial coverage
          if (enrichedItem.lat && enrichedItem.lon) {
            coverageTracker.recordLocation(enrichedItem.lat, enrichedItem.lon);
          }

          // STAGE 6: Deduplication Stage
          if (dedupEngine.add(enrichedItem)) {
            localityNewUnique++;
          }
        }

        // Record telemetry & density learning stats per locality
        telemetry.recordLocalityYield(loc.name, localityRawCount, localityNewUnique);
        densityLearningEngine.recordYield(cityName, category, loc.name, localityNewUnique);
      } catch (locErr) {
        console.warn(`[Pipeline] Warning: Query for locality '${loc.name}' encountered error: ${locErr.message}. Continuing to next locality to guarantee all locations are scraped...`);
        if (onQueryComplete) {
          onQueryComplete(searchQuery, Date.now() - queryStartTime);
        }
      }
    }

    const batchNetNewUnique = dedupEngine.masterList.length - initialUniqueCount;

    // STAGE 7: Coverage Analysis Stage
    coverageAnalyzer.evaluateBatchYield(batchNetNewUnique);
    continueProcessing = true; // Force scanning of ALL localities of the city as requested by user
    localityIndex += batchSize;
  }

  // Also execute general city query as baseline fallback
  if (dedupEngine.masterList.length < 15) {
    console.log(`[Pipeline] Running city-wide baseline sweep for '${category}' in '${cityName}'...`);
    const baselineQuery = `${category} in ${cityName}`;
    if (onBaselineStart) {
      onBaselineStart();
    }
    if (onQueryStart) {
      onQueryStart(baselineQuery);
    }
    const queryStartTime = Date.now();
    const baselineResults = await scrapeGoogleMapsQuery(baselineQuery, category, cityName, jobId);
    const queryDuration = Date.now() - queryStartTime;
    if (onQueryComplete) {
      onQueryComplete(baselineQuery, queryDuration);
    }
    for (const item of baselineResults) {
      const enrichedItem = await enrichIncompleteListing(item);
      dedupEngine.add(enrichedItem);
    }
  }

  // STAGE 8: Export Stage & Telemetry Summary
  const summary = telemetry.getMetricsSummary();
  console.log(`\n======================================================`);
  console.log(`[Stage 8: Export] Pipeline execution completed! Summary:`);
  console.log(`- Total Unique Listings Compiled: ${dedupEngine.masterList.length}`);
  console.log(`- Duplicate Listings Filtered: ${summary.duplicateCount}`);
  console.log(`- Localities Searched: ${summary.localityCount}`);
  console.log(`- Average Yield Per Locality: ${summary.averageYieldPerLocality}`);
  console.log(`- Spatial Cells Covered: ${coverageTracker.getCoverageCellCount()}`);
  console.log(`- Total Execution Time: ${(summary.executionDurationMs / 1000).toFixed(1)}s`);
  console.log(`======================================================\n`);

  return dedupEngine.masterList;
}

module.exports = {
  scrapeLocalBusinesses
};
