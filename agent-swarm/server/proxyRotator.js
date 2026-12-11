const fs = require('fs');
const path = require('path');

// Configuration
const configPath = path.join(__dirname, 'config.json');
let config = {};
try {
  config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch (err) {
  console.error(`[ProxyRotator] Failed to load config.json: ${err.message}`);
}

const COOLDOWN_DURATION_MS = (config.proxy && config.proxy.cooldownMs) || 30 * 60 * 1000; // default 30 mins
const MAX_CONSECUTIVE_FAILURES = (config.proxy && config.proxy.maxFailuresBeforeCooldown) || 3;

// Centralized state
let proxies = [];
let rotationIndex = 0;
const jobToProxyMap = new Map(); // Maps jobId -> proxyId

// Initialize the proxy pool with tracking statistics
if (config.proxy && Array.isArray(config.proxy.pool)) {
  proxies = config.proxy.pool.map((p, idx) => {
    const host = p.host;
    const port = p.port || '80';
    const username = p.username || '';
    const password = p.password || '';

    const serverUrl = `http://${host}:${port}`;
    let authUrl = serverUrl;
    if (username && password) {
      authUrl = `http://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}:${port}`;
    }

    return {
      id: `Proxy #${idx + 1}`,
      host,
      port,
      username,
      password,
      serverUrl,
      authUrl,
      // Runtime Statistics
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      consecutiveFailures: 0,
      lastFailureTime: null,
      averageResponseTime: 0,
      totalResponseTime: 0,
      status: "Healthy", // "Healthy" | "Cooldown"
      cooldownUntil: null
    };
  });
}

// Validation check: Warn if enabled but empty
if (config.proxy && config.proxy.enabled && proxies.length === 0) {
  console.warn(`[ProxyRotator] WARNING: Proxy support is enabled in config.json, but no valid proxies are configured in the pool. Falling back to direct connections.`);
}

/**
 * Checks if proxy support is enabled.
 */
function isEnabled() {
  return !!(
    config.proxy &&
    config.proxy.enabled &&
    proxies.length > 0
  );
}

/**
 * Exposes maxRetries configuration limit.
 */
function getMaxRetries() {
  return (config.proxy && typeof config.proxy.maxRetries === 'number') ? config.proxy.maxRetries : 3;
}

/**
 * Checks if a proxy's cooldown has expired, restoring it to healthy if it did.
 */
function checkAndRestoreCooldown(proxy) {
  if (proxy.status === "Cooldown" && proxy.cooldownUntil && Date.now() > proxy.cooldownUntil) {
    proxy.status = "Healthy";
    proxy.consecutiveFailures = 0;
    proxy.cooldownUntil = null;
    console.log(`[ProxyRotator] [${proxy.id}] Cooldown Finished. Restored to Healthy.`);
    return true;
  }
  return false;
}

/**
 * Returns the active proxy for a specific jobId (stickiness).
 * If no jobId is specified, performs a standard round-robin selection.
 */
function getProxyForJob(jobId) {
  if (!isEnabled()) {
    return null;
  }

  // 1. Check for sticky proxy session
  if (jobId && jobToProxyMap.has(jobId)) {
    const proxyId = jobToProxyMap.get(jobId);
    const proxy = proxies.find(p => p.id === proxyId);
    if (proxy) {
      checkAndRestoreCooldown(proxy);
      if (proxy.status === "Healthy") {
        console.log(`[ProxyRotator] [${proxy.id}] Selected (Sticky) for Job: ${jobId}`);
        return proxy;
      } else {
        console.log(`[ProxyRotator] [${proxy.id}] Sticky proxy for Job: ${jobId} is in cooldown. Re-routing session.`);
        jobToProxyMap.delete(jobId);
      }
    }
  }

  // 2. Select next available healthy proxy
  const poolSize = proxies.length;
  for (let i = 0; i < poolSize; i++) {
    const index = (rotationIndex + i) % poolSize;
    const proxy = proxies[index];

    checkAndRestoreCooldown(proxy);

    if (proxy.status === "Healthy") {
      rotationIndex = (index + 1) % poolSize; // Advance rotation index for next session
      if (jobId) {
        jobToProxyMap.set(jobId, proxy.id);
      }
      console.log(`[ProxyRotator] [${proxy.id}] Selected for Job: ${jobId || 'one-off'}`);
      return proxy;
    }
  }

  // 3. Fallback: all proxies in cooldown
  console.warn(`[ProxyRotator] WARNING: All proxies in the pool are currently in cooldown! Falling back to direct connection.`);
  return null;
}

/**
 * Force-removes the sticky proxy mapping for a job, so the next request selects a new proxy.
 */
function rotateProxyForJob(jobId) {
  if (!jobId) return;
  if (jobToProxyMap.has(jobId)) {
    const oldProxyId = jobToProxyMap.get(jobId);
    jobToProxyMap.delete(jobId);
    console.log(`[ProxyRotator] Rotating proxy for Job: ${jobId} (Previously: ${oldProxyId}). Next step will fetch next proxy.`);
  }
}

/**
 * Updates statistics on request success.
 */
function reportSuccess(proxyId, responseTimeMs = 0) {
  const proxy = proxies.find(p => p.id === proxyId);
  if (!proxy) return;

  proxy.totalRequests++;
  proxy.successfulRequests++;
  proxy.consecutiveFailures = 0;

  if (responseTimeMs > 0) {
    proxy.totalResponseTime += responseTimeMs;
    proxy.averageResponseTime = Math.round(proxy.totalResponseTime / proxy.successfulRequests);
  }

  const successRate = Math.round((proxy.successfulRequests / proxy.totalRequests) * 100);
  console.log(`[ProxyRotator] [${proxy.id}] Request Success (${responseTimeMs}ms). Success rate: ${successRate}%, Total requests: ${proxy.totalRequests}`);
}

/**
 * Updates statistics on request failure and puts it in cooldown if it hits the limit.
 */
function reportFailure(proxyId, error) {
  const proxy = proxies.find(p => p.id === proxyId);
  if (!proxy) return;

  proxy.totalRequests++;
  proxy.failedRequests++;
  proxy.consecutiveFailures++;
  proxy.lastFailureTime = Date.now();

  const errMsg = error ? (error.message || error) : 'Unknown error';
  const errCode = error && (error.code || error.message);
  const knownNetworkErrors = [
    'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNABORTED',
    'ENOTFOUND', 'ERR_PROXY_CONNECTION_FAILED', 'ERR_TUNNEL_CONNECTION_FAILED'
  ];
  const isNetworkError = knownNetworkErrors.some(k => errCode && errCode.toString().includes(k));

  if (isNetworkError) {
    console.warn(`[ProxyRotator] [${proxy.id}] Identified network error: ${errCode}`);
  } else {
    console.warn(`[ProxyRotator] [${proxy.id}] Request Failed. Reason: "${errMsg}". Consecutive failures: ${proxy.consecutiveFailures}`);
  }

  if (proxy.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
    proxy.status = "Cooldown";
    proxy.cooldownUntil = Date.now() + COOLDOWN_DURATION_MS;
    console.warn(`[ProxyRotator] [${proxy.id}] Entering Cooldown for ${COOLDOWN_DURATION_MS / 60000} minutes due to ${proxy.consecutiveFailures} consecutive failures.`);
  }
}

/**
 * Releases memory/sticky mapping when a scraping job concludes.
 */
function releaseJob(jobId) {
  if (!jobId) return;
  if (jobToProxyMap.has(jobId)) {
    const proxyId = jobToProxyMap.get(jobId);
    jobToProxyMap.delete(jobId);
    console.log(`[ProxyRotator] Released job session: ${jobId} (Proxy was ${proxyId}).`);
  }
}

/**
 * Helper to fetch tracking metrics.
 */
function getStats() {
  return proxies.map(p => ({
    id: p.id,
    host: p.host,
    port: p.port,
    status: p.status,
    totalRequests: p.totalRequests,
    successfulRequests: p.successfulRequests,
    failedRequests: p.failedRequests,
    consecutiveFailures: p.consecutiveFailures,
    averageResponseTimeMs: p.averageResponseTime,
    cooldownRemainingMs: p.cooldownUntil ? Math.max(0, p.cooldownUntil - Date.now()) : 0
  }));
}

module.exports = {
  isEnabled,
  getMaxRetries,
  getProxyForJob,
  rotateProxyForJob,
  reportSuccess,
  reportFailure,
  releaseJob,
  getStats
};
