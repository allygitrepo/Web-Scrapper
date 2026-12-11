/**
 * Telemetry & Metrics System
 * Observability, metrics collection, and execution stats tracker for the coverage engine.
 */

class TelemetrySystem {
  constructor() {
    this.reset();
  }

  reset() {
    this.startTime = Date.now();
    this.metrics = {
      executionDurationMs: 0,
      localityCount: 0,
      rawListingsDiscovered: 0,
      uniqueListingsDiscovered: 0,
      duplicateCount: 0,
      cacheHits: 0,
      cacheMisses: 0,
      retryCount: 0,
      circuitBreakerTrips: 0,
      failedSearches: 0,
      enrichmentAttempts: 0,
      enrichmentSuccesses: 0,
      localityYields: {} // maps localityName -> count
    };
  }

  recordCacheHit(source = "LocalityCache") {
    this.metrics.cacheHits++;
  }

  recordCacheMiss() {
    this.metrics.cacheMisses++;
  }

  recordRetry() {
    this.metrics.retryCount++;
  }

  recordCircuitBreakerTrip() {
    this.metrics.circuitBreakerTrips++;
  }

  recordFailedSearch() {
    this.metrics.failedSearches++;
  }

  recordLocalityYield(localityName, rawCount, uniqueCount) {
    this.metrics.localityCount++;
    this.metrics.rawListingsDiscovered += rawCount;
    this.metrics.uniqueListingsDiscovered += uniqueCount;
    this.metrics.localityYields[localityName] = uniqueCount;
  }

  recordDuplicate(count = 1) {
    this.metrics.duplicateCount += count;
  }

  recordEnrichment(success = true) {
    this.metrics.enrichmentAttempts++;
    if (success) this.metrics.enrichmentSuccesses++;
  }

  getMetricsSummary() {
    this.metrics.executionDurationMs = Date.now() - this.startTime;
    const avgYield = this.metrics.localityCount > 0 
      ? (this.metrics.uniqueListingsDiscovered / this.metrics.localityCount).toFixed(1)
      : 0;

    return {
      ...this.metrics,
      averageYieldPerLocality: parseFloat(avgYield),
      enrichmentSuccessRate: this.metrics.enrichmentAttempts > 0 
        ? `${((this.metrics.enrichmentSuccesses / this.metrics.enrichmentAttempts) * 100).toFixed(1)}%` 
        : "N/A"
    };
  }
}

const telemetry = new TelemetrySystem();
module.exports = { telemetry, TelemetrySystem };
