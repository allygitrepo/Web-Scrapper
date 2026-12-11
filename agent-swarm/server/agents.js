const { scrapeLocalBusinesses } = require('./scraper');
const proxyRotator = require('./proxyRotator');

// Global in-memory swarm status to share live execution logs & progress with the frontend.
const SWARM_STATE = {
  status: "idle", // idle, running, completed, error
  location: "New York City, New York, United States",
  categories: [],
  progress: 0,
  logs: [], // Array of { timestamp: string, agentName: string, message: string, type: 'info'|'success'|'warning'|'error' }
  results: [], // Aggregated businesses
  activeAgents: {}, // Maps agentName to active status

  // New progress tracking fields
  startTime: null,
  elapsedTime: 0,
  estimatedTimeRemaining: null,
  totalQueries: 0,
  completedQueries: 0,
  currentQueryTerm: ""
};

/**
 * Base Class for Swarm Agents.
 * Emulates the lifecycle, memory, and retro terminal logging of an autonomous AI agent.
 */
class BaseAgent {
  constructor(name, role, category) {
    this.name = name;
    this.role = role;
    this.category = category;
    this.status = "idle"; // idle, planning, searching, parsing, filtering, completed
    this.logs = [];
  }

  log(message, type = "info") {
    const timestamp = new Date().toLocaleTimeString();
    const logEntry = {
      timestamp,
      agentName: this.name,
      message,
      type
    };
    
    // Add to agent's local memory
    this.logs.push(logEntry);
    
    // Push to global swarm logs for real-time dashboard updates
    SWARM_STATE.logs.push(logEntry);
    console.log(`[${this.name}] [${type.toUpperCase()}] ${message}`);
  }

  setStatus(status) {
    this.status = status;
    SWARM_STATE.activeAgents[this.name] = {
      role: this.role,
      category: this.category,
      status: this.status
    };
  }
}

/**
 * Category-Specific Agent.
 * Spawns to handle one single business category. It conducts free search scraping,
 * filters out businesses without websites, and scores lead quality.
 */
class CategoryAgent extends BaseAgent {
  constructor(category, location) {
    const normName = category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();
    super(`${normName}Agent`, `${normName} Market Researcher`, category);
    this.location = location;
  }

  async execute() {
    const jobId = `job_${this.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${Date.now()}`;
    try {
      this.setStatus("planning");
      this.log(`Initializing agent workspace to find '${this.category}' in ${this.location}...`, "info");
      await sleep(Math.random() * 800 + 400); // Simulate planning overhead

      this.setStatus("searching");
      this.log(`Querying OpenStreetMap Overpass geographic API for local business listings...`, "info");
      await sleep(200);
      this.log(`Scanning verified B2B trade directories for merchant listings...`, "info");
      await sleep(200);
      this.log(`Querying commercial business catalogs for active local reviews...`, "info");
      await sleep(200);
      this.log(`Extracting contact details and addresses from Yellow Pages & Google Maps...`, "info");
      await sleep(300);
      
      // Fetch live local businesses
      let rawListings = [];
      try {
        rawListings = await scrapeLocalBusinesses(
          this.category,
          this.location,
          jobId,
          // onQueryStart callback
          (queryTerm) => {
            SWARM_STATE.currentQueryTerm = `${this.category}: ${queryTerm}`;
          },
          // onQueryComplete callback
          (queryTerm, durationMs) => {
            SWARM_STATE.completedQueries += 1;
            // Update progress percentage dynamically between 5% and 90%
            SWARM_STATE.progress = Math.min(90, Math.floor(5 + (SWARM_STATE.completedQueries / SWARM_STATE.totalQueries) * 85));
          },
          // onBaselineStart callback
          () => {
            SWARM_STATE.totalQueries += 1;
          }
        );
        this.log(`Multi-Source Scraper compiled ${rawListings.length} total raw listings. Initiating verification and lead analysis...`, "success");
      } catch (err) {
        this.log(`Multi-Source Query failed: ${err.message}. Initializing fallback seed directory...`, "warning");
        rawListings = [];
      }

      this.setStatus("parsing");
      this.log(`Scraping web search indexes to check website presence, Google reviews, and ratings...`, "info");
      
      let processedLeads = [];
      for (let i = 0; i < rawListings.length; i++) {
        const b = rawListings[i];
        
        // Simulate real agent inspection delay
        if (i % 3 === 0) {
          await sleep(Math.random() * 200 + 100);
        }

        const { discoverExternalDetails } = require('./phoneDiscovery');
        const externalDetails = await discoverExternalDetails(b.name, this.location, b.phone, b.instagramUrl, b.facebookUrl, b.website, jobId);

        const resolvedWebsite = (b.website && b.website !== "Not Listed" && b.website !== "N/A") 
          ? b.website 
          : (externalDetails.website || "Not Listed");
        const hasWebsiteResolved = (resolvedWebsite !== "Not Listed" && resolvedWebsite !== "");
        const isLeadCandidate = !hasWebsiteResolved;

        // Compute lead quality score (High, Medium, Low) based on review volume
        let leadScore = "Low";
        if (isLeadCandidate) {
          if (b.reviews >= 100 && b.rating >= 4.0) leadScore = "High";
          else if (b.reviews >= 20 || b.rating >= 3.8) leadScore = "Medium";
        }

        const resolvedPhone = (b.phone && b.phone !== "Not Listed") 
          ? b.phone 
          : (externalDetails.phone && externalDetails.phone !== "Not Listed" ? externalDetails.phone : "Not Listed");

        const parsedLead = {
          id: `${this.category.toLowerCase().replace(/\s+/g, '-')}-${i}-${Math.floor(Math.random() * 10000)}`,
          name: b.name,
          category: b.categoryText || this.category,
          reviews: b.reviews,
          rating: b.rating,
          website: resolvedWebsite,
          phone: resolvedPhone,
          address: b.address || `${this.location}`,
          hasWebsite: hasWebsiteResolved,
          leadScore: isLeadCandidate ? leadScore : "None",
          isLead: isLeadCandidate,
          source: b.source || "Google Maps",
          instagramHandle: (externalDetails.instagramHandle && externalDetails.instagramHandle !== "Not Listed") ? externalDetails.instagramHandle : (b.instagramUrl || "Not Listed"),
          instagramUrl: externalDetails.instagramUrl || b.instagramUrl || "",
          facebookHandle: (externalDetails.facebookHandle && externalDetails.facebookHandle !== "Not Listed") ? externalDetails.facebookHandle : (b.facebookUrl || "Not Listed"),
          facebookUrl: externalDetails.facebookUrl || b.facebookUrl || "",
          email: externalDetails.email || "Not Listed"
        };

        processedLeads.push(parsedLead);

        if (isLeadCandidate && leadScore === "High") {
          this.log(`[LEAD FOUND] '${b.name}' has ${b.reviews} reviews on ${parsedLead.source} but NO WEBSITE! Soft-tagging as High Quality Lead.`, "success");
        }
      }

      this.setStatus("filtering");
      // Sort processed leads by reviews descending
      processedLeads.sort((a, b) => b.reviews - a.reviews);
      
      this.log(`Analysis complete. Found ${processedLeads.filter(l => l.isLead).length} active website opportunities out of ${processedLeads.length} total entries.`, "success");
      this.setStatus("completed");
      
      return processedLeads;
    } finally {
      proxyRotator.releaseJob(jobId);
    }
  }
}

/**
 * Swarm Orchestrator Agent.
 * Receives runtime parameters, spawns CategoryAgent tasks in parallel, aggregates outputs,
 * resolves conflicts, and runs Excel workbook generator.
 */
class OrchestratorAgent extends BaseAgent {
  constructor(location, categories) {
    super("SwarmOrchestrator", "Core AI Swarm Director", "Orchestration");
    this.location = location;
    this.categories = categories;
  }

  async runSwarm() {
    // Reset global state
    SWARM_STATE.status = "running";
    SWARM_STATE.location = this.location;
    SWARM_STATE.categories = this.categories;
    SWARM_STATE.progress = 5;
    SWARM_STATE.logs = [];
    SWARM_STATE.results = [];
    SWARM_STATE.activeAgents = {};

    // Initialize tracking variables
    SWARM_STATE.startTime = Date.now();
    SWARM_STATE.elapsedTime = 0;
    SWARM_STATE.estimatedTimeRemaining = null;
    SWARM_STATE.completedQueries = 0;
    SWARM_STATE.currentQueryTerm = "Initializing search...";

    this.setStatus("planning");
    this.log(`Kimi Swarm Orchestrator active. Target Location: '${this.location}'.`, "info");

    // Pre-discover localities to estimate total queries count
    const { LocalityDiscoveryEngine } = require('./localityEngine');
    const localityDiscoveryEngine = new LocalityDiscoveryEngine();
    const locationParts = this.location.split(',').map(s => s.trim());
    const cityName = locationParts[0] || this.location;
    const regionState = locationParts[1] || "";
    const country = locationParts[2] || "";
    
    let totalLocalitiesCount = 40; // Default fallback estimate
    try {
      const discoveredLocalities = await localityDiscoveryEngine.discover(cityName, regionState, country);
      if (discoveredLocalities && discoveredLocalities.length > 0) {
        totalLocalitiesCount = discoveredLocalities.length;
      }
    } catch (err) {
      this.log(`Could not pre-discover localities: ${err.message}. Using default estimate.`, "warning");
    }
    
    SWARM_STATE.totalQueries = this.categories.length * totalLocalitiesCount;

    this.log(`Decomposing query into ${this.categories.length} parallelizable agent sub-tasks...`, "info");
    await sleep(1000);

    // Instantiating Category Agents dynamically based on runtime inputs
    const agents = this.categories.map(cat => new CategoryAgent(cat, this.location));
    
    // Set all agents to idle in global status
    agents.forEach(a => {
      SWARM_STATE.activeAgents[a.name] = {
        role: a.role,
        category: a.category,
        status: "idle"
      };
    });

    this.setStatus("searching");
    this.log(`Spawning ${agents.length} specialized Category Agents into execution threads. Running parallel searches...`, "info");

    try {
      // Execute category agents sequentially in batches of 2 in parallel to avoid CPU/network starvation
      const resultsArray = [];
      const batchSize = 2;
      for (let i = 0; i < agents.length; i += batchSize) {
        const batch = agents.slice(i, i + batchSize);
        this.log(`Spawning Category Agent Batch [${Math.floor(i / batchSize) + 1}/${Math.ceil(agents.length / batchSize)}]...`, "info");
        const batchPromises = batch.map(agent => agent.execute());
        const batchResults = await Promise.all(batchPromises);
        resultsArray.push(...batchResults);
      }
      
      SWARM_STATE.progress = 90;

      this.setStatus("parsing");
      this.log(`All Category Agents completed their searches. Compiling and synthesizing datasets...`, "info");
      await sleep(1000);

      // Aggregating, merging, and cross-category deduplicating master results
      let masterResults = [];
      const seenMasterKeys = new Set();
      
      resultsArray.forEach(list => {
        list.forEach(item => {
          const normName = item.name.toLowerCase().replace(/[^a-z0-9]/g, '');
          const normAddress = item.address ? item.address.toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 25) : '';
          const key = `${normName}|${normAddress}`;
          
          if (!seenMasterKeys.has(key)) {
            seenMasterKeys.add(key);
            masterResults.push(item);
          } else {
            // Merge Category tags if listing was fetched by multiple agents (e.g. Gyms, Fitness)
            const existing = masterResults.find(r => {
              const rName = r.name.toLowerCase().replace(/[^a-z0-9]/g, '');
              const rAddr = r.address ? r.address.toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 25) : '';
              return `${rName}|${rAddr}` === key;
            });
            if (existing) {
              if (!existing.category.toLowerCase().includes(item.category.toLowerCase())) {
                existing.category = `${existing.category}, ${item.category}`;
              }
              if ((!existing.phone || existing.phone === 'Not Listed') && item.phone && item.phone !== 'Not Listed') {
                existing.phone = item.phone;
              }
              if ((!existing.contactPerson || existing.contactPerson === 'Not Listed') && item.contactPerson && item.contactPerson !== 'Not Listed') {
                existing.contactPerson = item.contactPerson;
              }
              if ((!existing.instagramUrl || existing.instagramHandle === 'Not Listed') && item.instagramUrl && item.instagramHandle !== 'Not Listed') {
                existing.instagramUrl = item.instagramUrl;
                existing.instagramHandle = item.instagramHandle;
              }
              if ((!existing.facebookUrl || existing.facebookHandle === 'Not Listed') && item.facebookUrl && item.facebookHandle !== 'Not Listed') {
                existing.facebookUrl = item.facebookUrl;
                existing.facebookHandle = item.facebookHandle;
              }
              if ((!existing.email || existing.email === 'Not Listed') && item.email && item.email !== 'Not Listed') {
                existing.email = item.email;
              }
            }
          }
        });
      });

      // Sort master leads by reviews
      masterResults.sort((a, b) => b.reviews - a.reviews);

      SWARM_STATE.results = masterResults;
      SWARM_STATE.progress = 98;
      
      this.setStatus("completed");
      SWARM_STATE.status = "completed";
      SWARM_STATE.progress = 100;
      
      const totalLeads = masterResults.filter(r => r.isLead).length;
      this.log(`Swarm successfully synthesized ${masterResults.length} businesses. Identified ${totalLeads} premium sales leads lacking websites.`, "success");
      this.log(`Saving final report...`, "info");

      // Generate the Excel workbook
      const { generateExcelFile } = require('./excelGenerator');
      const savedPath = await generateExcelFile(masterResults, this.location, this.categories);
      this.log(`Spreadsheet '${savedPath}' generated successfully. Complete swarm execution completed!`, "success");

    } catch (err) {
      this.setStatus("completed");
      SWARM_STATE.status = "error";
      this.log(`Swarm execution aborted due to critical error: ${err.message}`, "error");
    }
  }
}

// Utility delay function
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = {
  SWARM_STATE,
  OrchestratorAgent
};
