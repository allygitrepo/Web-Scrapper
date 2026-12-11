const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { SWARM_STATE, OrchestratorAgent } = require('./agents');
const { SITE_SCRAPER_STATE, runSiteScrape } = require('./siteScraper');

const app = express();
const PORT = process.env.PORT || 8000;

// Enable CORS so the React frontend can query our backend
app.use(cors());
app.use(express.json());

// Serving standard static files from compiled frontend if deployed in production
app.use(express.static(path.join(__dirname, '../frontend/dist')));

/**
 * Endpoint to start the Multi-Agent Swarm execution.
 * Dynamically receives location and categories.
 */
app.post('/api/swarm/start', (req, res) => {
  const { location, categories } = req.body;

  if (!location || !categories || !Array.isArray(categories) || categories.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Please provide a valid location and a non-empty array of categories."
    });
  }

  // If already running, prevent spawning another swarm
  if (SWARM_STATE.status === "running") {
    return res.status(400).json({
      success: false,
      message: "Agent Swarm is already running. Please wait for the current run to complete."
    });
  }

  // Initialize Orchestrator and run swarm asynchronously (background execution)
  const orchestrator = new OrchestratorAgent(location, categories);

  // Kick off the swarm
  orchestrator.runSwarm().catch(err => {
    console.error("[Server] Swarm background execution crashed:", err);
  });

  return res.status(200).json({
    success: true,
    message: "Agent Swarm launched successfully. Streaming real-time execution...",
    location,
    categoriesCount: categories.length
  });
});

/**
 * Returns the active swarm state (progress, logs, listings, active agents).
 * The frontend polls this endpoint to update its UI in real time.
 */
app.get('/api/swarm/status', (req, res) => {
  if (SWARM_STATE.status === "running" && SWARM_STATE.startTime) {
    SWARM_STATE.elapsedTime = Math.floor((Date.now() - SWARM_STATE.startTime) / 1000);

    const completed = SWARM_STATE.completedQueries;
    const total = SWARM_STATE.totalQueries || (SWARM_STATE.categories.length * 40);
    const remaining = Math.max(0, total - completed);

    if (completed > 0) {
      const avgDuration = SWARM_STATE.elapsedTime / completed;
      // Categories execution batch size is 2 in parallel.
      // We check active searching/parsing agents to see current parallelism.
      const activeSearchingAgents = Object.values(SWARM_STATE.activeAgents).filter(a => a.status === "searching" || a.status === "parsing").length;
      const parallelism = Math.max(1, activeSearchingAgents);
      SWARM_STATE.estimatedTimeRemaining = Math.max(0, Math.floor((remaining * avgDuration) / parallelism));
    } else {
      // Prior to completing any queries, assume 25 seconds per query
      const parallelism = Math.min(Math.max(1, SWARM_STATE.categories.length), 2);
      SWARM_STATE.estimatedTimeRemaining = Math.max(0, Math.floor((total * 25) / parallelism));
    }
  } else if (SWARM_STATE.status === "completed") {
    SWARM_STATE.estimatedTimeRemaining = 0;
  }
  return res.json(SWARM_STATE);
});

/**
 * Streams the synthesized Excel spreadsheet to the user.
 */
app.get('/api/swarm/download-excel', (req, res) => {
  const location = req.query.location || "Rajkot, Gujarat, India";
  const cityName = location.split(',')[0].trim();
  const fileSafeCity = cityName.toLowerCase().replace(/[^a-z0-9]/g, '_');

  const outputDir = path.resolve(__dirname, '..');

  try {
    if (fs.existsSync(outputDir)) {
      const files = fs.readdirSync(outputDir);
      // Filter for files with format: Category_City_Day_Month_Year.xlsx (e.g. contains _cityname_ and ends with .xlsx)
      const matchingFiles = files.filter(f => {
        const lower = f.toLowerCase();
        return lower.endsWith('.xlsx') && lower.includes(`_${fileSafeCity}_`);
      });

      if (matchingFiles.length > 0) {
        // Sort by modification time descending to get the newest file
        matchingFiles.sort((a, b) => {
          const statA = fs.statSync(path.join(outputDir, a));
          const statB = fs.statSync(path.join(outputDir, b));
          return statB.mtimeMs - statA.mtimeMs;
        });

        const latestFile = matchingFiles[0];
        const filePath = path.join(outputDir, latestFile);
        console.log(`[Server] Serving dynamically located Excel file: ${latestFile}`);
        return res.download(filePath, latestFile);
      }
    }
  } catch (err) {
    console.error("[Server] Error finding dynamic leads file:", err);
  }

  // Fallback: check original static format if dynamic logic found nothing
  const fallbackPath = path.join(outputDir, `${fileSafeCity}_leads.xlsx`);
  if (fs.existsSync(fallbackPath)) {
    return res.download(fallbackPath, `${fileSafeCity}_business_leads.xlsx`);
  }

  const stdPath = path.join(outputDir, 'rajkot_leads.xlsx');
  if (fs.existsSync(stdPath)) {
    return res.download(stdPath, 'rajkot_business_leads.xlsx');
  }

  return res.status(404).json({
    success: false,
    message: `Excel sheet report for '${cityName}' was not found. Please run the Swarm first to generate it.`
  });
});

/**
 * AI Lead Outreach Pitch Generator.
 * Generates a highly personalized sales copy targeting a business that lacks a website.
 */
app.post('/api/swarm/generate-pitch', (req, res) => {
  const { name, category, reviews, rating, address, phone, source } = req.body;

  if (!name || !category) {
    return res.status(400).json({
      success: false,
      message: "Business name and category are required to generate a custom pitch."
    });
  }

  const reviewVolume = reviews || 0;
  const ratingVal = rating || 0.0;
  const businessPhone = phone || "N/A";
  const businessAddress = address || "Local Region";
  const ratingSource = source || "Google Maps";

  // Build a highly tailored pitch draft
  const emailPitch = `
Subject: Helping local customers find ${name} online 🚀

Dear Team at ${name},

I hope this email finds you well. 

My name is [Your Name], and I lead a local web design and digital strategy agency. We were recently researching top-performing businesses in the ${category} category around the ${businessAddress.split(',')[0]} region, and your business stood out remarkably.

We noticed that on ${ratingSource}, you have an incredible reputation:
⭐ A stellar ${ratingVal} out of 5 stars
💬 Based on ${reviewVolume} authentic customer reviews!

This indicates that you provide exceptional service and your local customers absolutely love what you do. 

However, we also noticed that ${name} does not currently have an official website listed online. In today's digital landscape, over 81% of consumers research local businesses online before visiting them in person. Without a mobile-friendly website, many potential customers searching for "${category} near me" might end up visiting competitors who have websites, even if their services aren't as good as yours.

We would love to help you bridge this gap by designing a beautiful, modern, and high-converting single-page website for ${name} that:
1. Showcases your glowing ${ratingSource} reviews front and center.
2. Makes it extremely easy for new customers to find your hours, contact details (${businessPhone}), and services.
3. Automatically ranks higher on search results for local queries.

Because you already have such a strong foundation of positive reviews, launching a website will instantly amplify your business and drive a significant increase in calls and visits.

We are currently running a special promotion for local businesses in this category. Would you be open to a quick 5-minute call this week to look at a free custom mockup we've drafted for ${name}?

Looking forward to your success!

Warm regards,

[Your Name]
Lead Web Strategist
[Your Agency Name]
[Your Contact Number]
`.trim();

  return res.json({
    success: true,
    pitch: emailPitch
  });
});

/**
 * Start Website / E-Commerce Keyword Scraper.
 */
app.post('/api/site-scraper/start', (req, res) => {
  const { url, keyword, maxPages = 1 } = req.body || {};

  if (!url || typeof url !== 'string' || !url.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a valid website URL.'
    });
  }

  if (SITE_SCRAPER_STATE.status === 'running') {
    return res.status(400).json({
      success: false,
      message: 'A website scrape is already running. Please wait or stop it first.'
    });
  }

  runSiteScrape({
    url: url.trim(),
    keyword: (keyword || '').trim(),
    maxPages
  }).catch(err => {
    console.error('[Server] Site scraper background execution crashed:', err);
  });

  return res.status(200).json({
    success: true,
    message: 'Website scraper started successfully.'
  });
});

/**
 * Request graceful stop of the active Website / E-Commerce scrape.
 */
app.post('/api/site-scraper/stop', (req, res) => {
  if (SITE_SCRAPER_STATE.status === 'running') {
    SITE_SCRAPER_STATE.shouldStop = true;
    return res.json({ success: true, message: 'Stop signal sent.' });
  }
  return res.json({ success: false, message: 'No active website scrape.' });
});

/**
 * Poll Website / E-Commerce scraper status, logs, and results.
 */
app.get('/api/site-scraper/status', (req, res) => {
  if (SITE_SCRAPER_STATE.status === 'running' && SITE_SCRAPER_STATE.startTime) {
    SITE_SCRAPER_STATE.elapsedTime = Math.floor((Date.now() - SITE_SCRAPER_STATE.startTime) / 1000);
  }
  return res.json(SITE_SCRAPER_STATE);
});

/**
 * Download the generated Website / E-Commerce Excel file.
 */
app.get('/api/site-scraper/download-excel', (req, res) => {
  const filePath = SITE_SCRAPER_STATE.outputFile;
  if (filePath && fs.existsSync(filePath)) {
    return res.download(filePath, path.basename(filePath));
  }
  return res.status(404).json({
    success: false,
    message: 'No Excel file generated yet. Run a website scrape first.'
  });
});

// Fallback for SPA routing in production
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/dist/index.html'));
});

// Start listening
app.listen(PORT, () => {
  console.log(`[Server] Core FastAPI/Express backend listening on port ${PORT}`);
});
