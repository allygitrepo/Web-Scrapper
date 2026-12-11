import { useState, useEffect, useRef } from 'react';
import './App.css';
import SwarmTopology from './SwarmTopology';
import SiteScraperPage from './SiteScraperPage';

const LOCATION_DATA = {
  "United States": {
    "New York": ["New York City", "Buffalo", "Rochester", "Albany", "Syracuse"],
    "California": ["Los Angeles", "San Francisco", "San Diego", "San Jose"],
    "Illinois": ["Chicago", "Naperville"],
    "Florida": ["Miami", "Orlando", "Tampa"],
    "Texas": ["Houston", "Dallas", "Austin"]
  },
  "India": {
    "Gujarat": ["Rajkot", "Ahmedabad", "Surat", "Vadodara", "Jamnagar", "Bhavnagar", "Morbi", "Junagadh", "Gandhinagar", "Anand", "Navsari", "Bharuch", "Vapi", "Valsad", "Porbandar", "Bhuj", "Gondal"],
    "Maharashtra": ["Mumbai", "Pune", "Nagpur", "Nashik", "Thane"],
    "Karnataka": ["Bangalore", "Mysore", "Mangalore"],
    "Delhi": ["Delhi", "New Delhi"],
    "Tamil Nadu": ["Chennai", "Coimbatore", "Madurai"],
    "Telangana": ["Hyderabad"],
    "West Bengal": ["Kolkata"],
    "Rajasthan": ["Jaipur", "Jodhpur", "Udaipur"],
    "Uttar Pradesh": ["Lucknow", "Noida", "Kanpur", "Varanasi"],
    "Madhya Pradesh": ["Indore", "Bhopal"],
    "Haryana & Punjab": ["Gurgaon", "Chandigarh", "Ludhiana"]
  }
};

export default function App() {
  // Navigation
  const [activeMode, setActiveMode] = useState("location"); // 'location' | 'site'
  const [activeMainTab, setActiveMainTab] = useState("swarm"); // swarm, leads

  // Swarm configuration
  const [selectedCountry, setSelectedCountry] = useState("India");
  const [selectedState, setSelectedState] = useState("Gujarat");
  const [selectedCity, setSelectedCity] = useState("Rajkot");
  const [customCity, setCustomCity] = useState("");
  
  const [categories, setCategories] = useState(["CVD Diamond", "Natural Diamond"]);
  const [newCategory, setNewCategory] = useState("");

  const getCombinedLocation = () => {
    if (selectedCountry === "All") return "India";
    if (selectedState === "All") return selectedCountry;
    if (selectedCity === "Custom" && customCity.trim()) {
      return `${customCity.trim()}, ${selectedState}, ${selectedCountry}`;
    }
    if (selectedCity === "All") return `${selectedState}, ${selectedCountry}`;
    return `${selectedCity}, ${selectedState}, ${selectedCountry}`;
  };

  const handleCountryChange = (e) => {
    const val = e.target.value;
    setSelectedCountry(val);
    setSelectedState("All");
    setSelectedCity("All");
  };

  const handleStateChange = (e) => {
    const val = e.target.value;
    setSelectedState(val);
    setSelectedCity("All");
  };

  // Swarm runtime state
  const [status, setStatus] = useState("idle"); // idle, running, completed, error
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState([]);
  const [results, setResults] = useState([]);
  const [activeAgents, setActiveAgents] = useState({});
  const [selectedLogTab, setSelectedLogTab] = useState("All");

  // Extended state for actual progress and ETA tracking
  const [startTime, setStartTime] = useState(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [estimatedTimeRemaining, setEstimatedTimeRemaining] = useState(null);
  const [totalQueries, setTotalQueries] = useState(0);
  const [completedQueries, setCompletedQueries] = useState(0);
  const [currentQueryTerm, setCurrentQueryTerm] = useState("");

  // Advanced Table Filters
  const [searchText, setSearchText] = useState("");
  const [filterCategory, setFilterCategory] = useState("All");
  const [filterWebsite, setFilterWebsite] = useState("all"); // all, opportunities, registered
  const [filterQuality, setFilterQuality] = useState("All"); // All, High, Medium, Low
  const [minReviews, setMinReviews] = useState(0);
  const [minRating, setMinRating] = useState(0);
  const [hasPhoneOnly, setHasPhoneOnly] = useState(false);

  // Sorting
  const [sortField, setSortField] = useState("reviews"); // reviews, rating, name
  const [sortOrder, setSortOrder] = useState("desc");

  // UI helpers
  const [toastMessage, setToastMessage] = useState("");
  const [activePitch, setActivePitch] = useState(null); // stores business info for modal
  const [generatedPitchText, setGeneratedPitchText] = useState("");
  const [isGeneratingPitch, setIsGeneratingPitch] = useState(false);

  const terminalRef = useRef(null);
  const pollIntervalRef = useRef(null);

  // Auto-scroll logs terminal to bottom on new log additions
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [logs, selectedLogTab, activeMainTab]);

  // Clean up poll interval on unmount
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, []);

  // Independent client-side clock to count up elapsed time second-by-second smoothly
  useEffect(() => {
    let timer;
    if (status === "running" && startTime) {
      timer = setInterval(() => {
        const sec = Math.floor((Date.now() - startTime) / 1000);
        setElapsedTime(sec);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [status, startTime]);

  const formatTime = (sec) => {
    if (sec === null || sec === undefined || isNaN(sec)) return "Calculating...";
    if (sec < 0) return "Almost done...";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m === 0) return `${s}s`;
    return `${m}m ${s}s`;
  };

  // Poll status from the backend during execution
  const startPolling = () => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);

    pollIntervalRef.current = setInterval(async () => {
      try {
        const response = await fetch('/api/swarm/status');
        if (response.ok) {
          const state = await response.json();
          setStatus(state.status);
          setProgress(state.progress);
          setLogs(state.logs);
          setResults(state.results);
          setActiveAgents(state.activeAgents);

          // Track new progress fields
          setStartTime(state.startTime);
          setElapsedTime(state.elapsedTime);
          setEstimatedTimeRemaining(state.estimatedTimeRemaining);
          setTotalQueries(state.totalQueries);
          setCompletedQueries(state.completedQueries);
          setCurrentQueryTerm(state.currentQueryTerm);

          // Stop polling if swarm is finished or in error
          if (state.status === 'completed' || state.status === 'error') {
            clearInterval(pollIntervalRef.current);
            showToast(state.status === 'completed' ? "Agent Swarm execution completed successfully!" : "Swarm execution encountered an error.");
            
            // If completed, automatically open the leads tab so they can inspect results!
            if (state.status === 'completed') {
              setActiveMainTab("leads");
            }
          }
        }
      } catch (err) {
        console.error("Error polling swarm status:", err);
      }
    }, 1000);
  };

  // Launch or Rerun Swarm
  const handleLaunchSwarm = async () => {
    if (status === 'running') return;
    
    setStatus("running");
    setProgress(5);
    setLogs([]);
    setResults([]);
    setActiveAgents({});
    setSelectedLogTab("All");
    
    // Reset extended progress variables
    setStartTime(null);
    setElapsedTime(0);
    setEstimatedTimeRemaining(null);
    setTotalQueries(0);
    setCompletedQueries(0);
    setCurrentQueryTerm("Initializing search...");
    
    // Auto-focus on Swarm Workspace so they can watch the agents run
    setActiveMainTab("swarm");

    try {
      const response = await fetch('/api/swarm/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ location: getCombinedLocation(), categories })
      });

      const data = await response.json();
      if (data.success) {
        showToast("Swarm Agents successfully initialized!");
        startPolling();
      } else {
        setStatus("error");
        showToast(data.message);
      }
    } catch {
      setStatus("error");
      showToast("Could not connect to backend server. Make sure it is running.");
    }
  };

  // Dynamic Categories Management
  const handleAddCategory = (e) => {
    e.preventDefault();
    if (!newCategory.trim()) return;
    const cat = newCategory.trim();
    if (!categories.map(c => c.toLowerCase()).includes(cat.toLowerCase())) {
      setCategories([...categories, cat]);
      showToast(`Category '${cat}' added.`);
    }
    setNewCategory("");
  };

  const handleDeleteCategory = (catToDelete) => {
    setCategories(categories.filter(c => c !== catToDelete));
    showToast(`Category '${catToDelete}' removed.`);
  };

  // Cold Outreach Pitch Generator Modal trigger
  const handleGeneratePitch = async (business) => {
    setActivePitch(business);
    setGeneratedPitchText("");
    setIsGeneratingPitch(true);

    try {
      const response = await fetch('/api/swarm/generate-pitch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(business)
      });
      const data = await response.json();
      if (data.success) {
        setGeneratedPitchText(data.pitch);
      } else {
        setGeneratedPitchText("Could not generate pitch automatically. Please draft manual email.");
      }
    } catch {
      setGeneratedPitchText("Error contacting backend AI pitch generator.");
    } finally {
      setIsGeneratingPitch(false);
    }
  };

  const handleCopyPitch = () => {
    navigator.clipboard.writeText(generatedPitchText);
    showToast("Pitch copied to clipboard!");
  };

  // Trigger Excel File Download from backend
  const handleDownloadExcel = () => {
    const encodedLoc = encodeURIComponent(getCombinedLocation());
    window.location.assign(`/api/swarm/download-excel?location=${encodedLoc}`);
    showToast("Downloading Excel spreadsheet report...");
  };

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 4000);
  };

  // Filtering results dynamically on the React side (Real-time dashboard updates)
  const getFilteredResults = () => {
    return results
      .filter(item => {
        // Global text search
        const matchText = searchText.toLowerCase();
        const matchesSearch = 
          item.name.toLowerCase().includes(matchText) ||
          item.address.toLowerCase().includes(matchText);

        // Category Filter
        const matchesCategory = filterCategory === "All" || item.category.toLowerCase() === filterCategory.toLowerCase();

        // Website Filter
        let matchesWebsite = true;
        if (filterWebsite === "opportunities") {
          matchesWebsite = !item.hasWebsite;
        } else if (filterWebsite === "registered") {
          matchesWebsite = item.hasWebsite;
        }

        // Quality Score Filter
        const matchesQuality = filterQuality === "All" || item.leadScore.toLowerCase() === filterQuality.toLowerCase();

        // Numeric threshold filters
        const matchesReviews = item.reviews >= minReviews;
        const matchesRating = item.rating >= minRating;

        // Contact info filter
        const matchesPhone = !hasPhoneOnly || (item.phone && item.phone !== "");

        return matchesSearch && matchesCategory && matchesWebsite && matchesQuality && matchesReviews && matchesRating && matchesPhone;
      })
      .sort((a, b) => {
        let comparison = 0;
        if (sortField === "reviews") comparison = a.reviews - b.reviews;
        else if (sortField === "rating") comparison = a.rating - b.rating;
        else if (sortField === "name") comparison = a.name.localeCompare(b.name);

        return sortOrder === "asc" ? comparison : -comparison;
      });
  };

  // Handle click on column header for sorting
  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("desc");
    }
  };

  const filteredResults = getFilteredResults();

  // Metrics calculations for the loaded datasets
  const totalAnalyzed = results.length;
  const totalOpportunities = results.filter(r => r.isLead).length;
  const highQualityLeads = results.filter(r => r.leadScore === "High").length;
  const averageRating = totalAnalyzed > 0 
    ? (results.reduce((acc, curr) => acc + curr.rating, 0) / totalAnalyzed).toFixed(1) 
    : "0.0";

  // List of active agent tabs in the log screen
  const agentNames = ["All", "Orchestrator", ...categories.map(c => `${c.charAt(0).toUpperCase() + c.slice(1).toLowerCase()}Agent`)];
  
  // Filter logs for the selected tab
  const filteredLogs = logs.filter(log => {
    if (selectedLogTab === "All") return true;
    if (selectedLogTab === "Orchestrator") return log.agentName === "SwarmOrchestrator";
    return log.agentName.toLowerCase() === selectedLogTab.toLowerCase();
  });

  return (
    <div className="dashboard-container">
      {/* Toast Alert */}
      {toastMessage && <div className="toast">{toastMessage}</div>}

      {/* Top Brand Header & 2 Main Mode Tabs */}
      <header className="header-glass" style={{ paddingBottom: '16px' }}>
        <div className="header-top" style={{ marginBottom: '16px' }}>
          <div className="brand-section">
            <div className="brand-icon">K</div>
            <div className="brand-title-group">
              <h1>Kimi Agent Swarm Leads Finder</h1>
              <p>Autonomous Multi-Agent Local Business &amp; E-Commerce Scraping Suite</p>
            </div>
          </div>

          <div className="main-tabs-bar" style={{ margin: 0, padding: '6px', gap: '8px' }}>
            <button
              className={`main-tab-link ${activeMode === 'location' ? 'active' : ''}`}
              onClick={() => setActiveMode('location')}
            >
              📍 Location-Based Keyword Fetching
              {status === 'running' && <span className="tab-status-dot active"></span>}
            </button>
            <button
              className={`main-tab-link ${activeMode === 'site' ? 'active' : ''}`}
              onClick={() => setActiveMode('site')}
            >
              🌐 Site-Based Scraper
            </button>
          </div>
        </div>
      </header>

      {/* TAB 1: LOCATION-BASED KEYWORD FETCHING */}
      {activeMode === 'location' && (
        <>
          <section className="header-glass">
            <div className="header-top">
              <div className="brand-title-group">
                <h2 style={{ fontSize: '16px', margin: 0 }}>📍 Location-Based Swarm Configuration</h2>
              </div>
              <div className="action-buttons">
            <button 
              className="primary-glow-btn" 
              onClick={handleLaunchSwarm}
              disabled={status === 'running' || categories.length === 0}
            >
              {status === 'running' ? (
                <>
                  <span className="spinner"></span> Swarm Scraping... {progress}%
                </>
              ) : results.length > 0 ? '🔄 Rerun Agent Swarm' : '🚀 Launch Swarm'}
            </button>
            
            <button 
              className="secondary-glass-btn"
              onClick={handleDownloadExcel}
              disabled={results.length === 0}
            >
              📊 Export to Excel
            </button>
          </div>
        </div>

        {/* Dynamic setup inputs */}
        <div className="settings-grid">
          <div className="input-group">
            <label>Target Location Selection</label>
            <div className="cascading-selects-wrapper">
              <div className="select-container">
                <span className="select-label">Country</span>
                <select 
                  className="filter-select glass-select"
                  value={selectedCountry}
                  onChange={handleCountryChange}
                  disabled={status === 'running'}
                >
                  <option value="All">All Countries</option>
                  {Object.keys(LOCATION_DATA).map(country => (
                    <option key={country} value={country}>{country}</option>
                  ))}
                </select>
              </div>

              <div className="select-container">
                <span className="select-label">State</span>
                <select 
                  className="filter-select glass-select"
                  value={selectedState}
                  onChange={handleStateChange}
                  disabled={status === 'running' || selectedCountry === 'All'}
                >
                  <option value="All">All States</option>
                  {selectedCountry !== 'All' && Object.keys(LOCATION_DATA[selectedCountry] || {}).map(st => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div className="select-container">
                <span className="select-label">City</span>
                <select 
                  className="filter-select glass-select"
                  value={selectedCity}
                  onChange={(e) => setSelectedCity(e.target.value)}
                  disabled={status === 'running' || selectedState === 'All'}
                >
                  <option value="All">All Cities</option>
                  {selectedState !== 'All' && (LOCATION_DATA[selectedCountry]?.[selectedState] || []).map(ct => (
                    <option key={ct} value={ct}>{ct}</option>
                  ))}
                  <option value="Custom">+ Other / Custom City...</option>
                </select>
              </div>

              {selectedCity === "Custom" && (
                <div className="select-container">
                  <span className="select-label">Enter Custom City Name</span>
                  <input
                    type="text"
                    className="glass-input"
                    placeholder="e.g. Morbi, Junagadh, etc."
                    value={customCity}
                    onChange={(e) => setCustomCity(e.target.value)}
                    disabled={status === 'running'}
                    style={{ padding: '8px 12px', fontSize: '13px' }}
                  />
                </div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '6px' }}>
              <span style={{ fontSize: '11px', color: '#8b5cf6', fontWeight: 500 }}>
                🎯 Selected Scope: <span style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{getCombinedLocation()}</span>
              </span>
              <span style={{ fontSize: '10px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '2px 8px', borderRadius: '12px', fontWeight: 600 }}>
                ⚡ Full City Coverage Mode: Scrapes ALL Locations & Sectors
              </span>
            </div>
          </div>

          <div className="categories-manager">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <label style={{ margin: 0 }}>Dynamic Swarm Categories ({categories.length})</label>
              {status !== 'running' && categories.length > 0 && (
                <button 
                  type="button"
                  className="clear-all-btn"
                  onClick={() => {
                    setCategories([]);
                    showToast("All categories removed.");
                  }}
                  style={{
                    background: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: '#fca5a5',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    transition: 'all 0.2s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(239, 68, 68, 0.25)';
                    e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.5)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'rgba(239, 68, 68, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.3)';
                  }}
                >
                  🗑️ Clear All
                </button>
              )}
            </div>
            <div className="badges-container">
              {categories.map((cat, idx) => (
                <span className="cat-badge" key={idx}>
                  {cat}
                  {status !== 'running' && (
                    <button 
                      className="delete-badge-btn" 
                      onClick={() => handleDeleteCategory(cat)}
                      title="Delete category"
                    >
                      &times;
                    </button>
                  )}
                </span>
              ))}
              {categories.length === 0 && (
                <span style={{ color: '#6b7280', fontSize: '12px', margin: 'auto' }}>
                  No categories set. Add a category below to start.
                </span>
              )}
            </div>
            
            {status !== 'running' && (
              <form onSubmit={handleAddCategory} className="add-category-form">
                <input 
                  type="text" 
                  className="glass-input" 
                  style={{ padding: '8px 12px', fontSize: '13px' }}
                  placeholder="Add custom category (e.g. Cafes, Gyms)"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                />
                <button type="submit" className="add-cat-btn">Add</button>
              </form>
            )}
          </div>
        </div>

        {/* Global Progress Bar */}
        {status === 'running' && (
          <div className="progress-container-rich">
            <div className="progress-meta-row">
              <span className="progress-status-text">
                🚀 Query {completedQueries}/{totalQueries || '...'}: <span className="highlight-text">{currentQueryTerm || 'Initializing search...'}</span>
              </span>
              <span className="progress-time-estimate">
                ⏱️ Elapsed: {formatTime(elapsedTime)} | Remaining: {formatTime(estimatedTimeRemaining)}
              </span>
            </div>
            <div className="progress-bar-container" style={{ marginTop: '8px' }}>
              <div className="progress-bar-fill" style={{ width: `${progress}%` }}></div>
            </div>
            <div className="progress-sub-text">
              {progress}% completed. Excel generation and download will be available immediately upon completion.
            </div>
          </div>
        )}
          </section>

      {/* Location Mode Sub-Tabs */}
      <nav className="main-tabs-bar">
        <button 
          className={`main-tab-link ${activeMainTab === 'swarm' ? 'active' : ''}`}
          onClick={() => setActiveMainTab('swarm')}
        >
          🧬 Swarm Command Center
          {status === 'running' && <span className="tab-status-dot active"></span>}
        </button>
        <button 
          className={`main-tab-link ${activeMainTab === 'leads' ? 'active' : ''}`}
          onClick={() => setActiveMainTab('leads')}
        >
          📋 Business Leads Database
          {results.length > 0 && (
            <span className="tab-count-badge">
              {totalOpportunities} Opportunities
            </span>
          )}
        </button>
      </nav>

      {/* Tab Contents */}
      <div className="tab-contents-container">
        
        {/* TAB 1: SWARM WORKSPACE (Topology & Logs) */}
        {activeMainTab === 'swarm' && (
          <div className="swarm-workspace-grid">
            
            {/* SVG Swarm Topology Card */}
            <section className="dashboard-card topology-card">
              <div className="card-title-bar" style={{ width: '100%' }}>
                <h2>🧬 Swarm Architecture Visualizer</h2>
                <span className={`badge ${status === 'running' ? 'web-opportunity' : 'web-registered'}`}>
                  {status.toUpperCase()}
                </span>
              </div>
              <SwarmTopology 
                categories={categories} 
                activeAgents={activeAgents}
                orchestratorStatus={status}
              />
            </section>

            {/* Retro green log screen Card */}
            <section className="dashboard-card">
              <div className="card-title-bar">
                <h2>📟 Swarm Agent Logs Console</h2>
                <span style={{ fontSize: '11px', color: '#06b6d4', fontFamily: 'monospace' }}>
                  {filteredLogs.length} entries
                </span>
              </div>

              {/* Console Log Tabs */}
              <div className="console-tabs">
                {agentNames.map((name, idx) => {
                  const key = name === "All" ? "All" : name === "Orchestrator" ? "Orchestrator" : name;
                  return (
                    <button 
                      key={idx}
                      className={`console-tab-btn ${selectedLogTab === key ? 'active' : ''}`}
                      onClick={() => setSelectedLogTab(key)}
                    >
                      {name === "All" ? "All Logs" : name === "Orchestrator" ? "Orchestrator" : name.replace('Agent', '')}
                    </button>
                  );
                })}
              </div>

              {/* Console Window */}
              <div className="console-terminal" ref={terminalRef}>
                {filteredLogs.length === 0 ? (
                  <div style={{ color: '#4b5563', textAlign: 'center', marginTop: '60px' }}>
                    [System Status: Online] Adjust settings and launch Kimi Swarm to initialize communication nodes...
                  </div>
                ) : (
                  filteredLogs.map((log, idx) => (
                    <div className={`log-row ${log.type}`} key={idx}>
                      <span className="log-time">[{log.timestamp}]</span>
                      <span className="log-agent">[{log.agentName.replace('Swarm', '')}]:</span>
                      <span className="log-text">{log.message}</span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: LEAD DATABASE & ADVANCED FILTERS */}
        {activeMainTab === 'leads' && (
          <div className="leads-workspace-container">
            
            {/* Analytical summary cards */}
            <div className="stats-summary-grid">
              <div className="stat-widget">
                <span className="stat-val">{totalAnalyzed}</span>
                <span className="stat-label">Total Scoped</span>
              </div>
              <div className="stat-widget">
                <span className="stat-val opportunity">{totalOpportunities}</span>
                <span className="stat-label">Web Opportunities</span>
              </div>
              <div className="stat-widget">
                <span className="stat-val" style={{ color: '#c084fc' }}>{highQualityLeads}</span>
                <span className="stat-label">High Quality Leads</span>
              </div>
              <div className="stat-widget">
                <span className="stat-val" style={{ color: '#fbbf24' }}>{averageRating} ★</span>
                <span className="stat-label">Avg Review Rating</span>
              </div>
            </div>

            {/* Interactive Lead Table Card */}
            <section className="dashboard-card">
              <div className="card-title-bar">
                <h2>📋 Scoped Business Listings & Lead Opportunity Table</h2>
                <span style={{ fontSize: '12px', color: '#9ca3af' }}>
                  Showing {filteredResults.length} / {results.length} records
                </span>
              </div>

              {/* Comprehensive filter toolbar */}
              <div className="filter-toolbar">
                <div className="search-wrapper">
                  <input 
                    type="text" 
                    className="glass-input" 
                    style={{ padding: '10px 16px', fontSize: '13px' }}
                    placeholder="🔍 Search business name or address..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                  />
                </div>

                <select 
                  className="filter-select"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                >
                  <option value="All">All Categories</option>
                  {categories.map((c, idx) => (
                    <option key={idx} value={c}>{c}</option>
                  ))}
                </select>

                <select 
                  className="filter-select"
                  value={filterWebsite}
                  onChange={(e) => setFilterWebsite(e.target.value)}
                >
                  <option value="all">Website: Show All</option>
                  <option value="opportunities">No Website Only (Leads)</option>
                  <option value="registered">Registered Websites</option>
                </select>

                <select 
                  className="filter-select"
                  value={filterQuality}
                  onChange={(e) => setFilterQuality(e.target.value)}
                >
                  <option value="All">All Quality Scores</option>
                  <option value="High">High Quality Leads</option>
                  <option value="Medium">Medium Quality</option>
                  <option value="Low">Low Quality</option>
                </select>

                {/* Advanced numbers filter inputs */}
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span style={{ fontSize: '9px', color: '#9ca3af', textTransform: 'uppercase', fontWeight: 600 }}>Min Reviews</span>
                    <input 
                      type="number" 
                      className="glass-input" 
                      style={{ padding: '6px 10px', width: '90px', fontSize: '12px' }}
                      min="0"
                      value={minReviews}
                      onChange={(e) => setMinReviews(Number(e.target.value))}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span style={{ fontSize: '9px', color: '#9ca3af', textTransform: 'uppercase', fontWeight: 600 }}>Min Rating</span>
                    <input 
                      type="number" 
                      className="glass-input" 
                      style={{ padding: '6px 10px', width: '90px', fontSize: '12px' }}
                      min="0"
                      max="5"
                      step="0.5"
                      value={minRating}
                      onChange={(e) => setMinRating(Number(e.target.value))}
                    />
                  </div>
                </div>

                {/* Phone presence filter */}
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#d1d5db', cursor: 'pointer', marginLeft: '8px' }}>
                  <input 
                    type="checkbox" 
                    checked={hasPhoneOnly} 
                    onChange={(e) => setHasPhoneOnly(e.target.checked)} 
                  />
                  Has Phone Number
                </label>
              </div>

              {/* Results Leads Table */}
              <div className="table-wrapper">
                <table className="leads-table">
                  <thead>
                    <tr>
                      <th onClick={() => handleSort("name")} style={{ cursor: 'pointer' }}>
                        Business Name {sortField === "name" && (sortOrder === "asc" ? "▲" : "▼")}
                      </th>
                      <th>Address</th>
                      <th>Contact Number</th>
                      <th>Email Address</th>
                      <th>Contact Person</th>
                      <th>Instagram Profile</th>
                      <th>Facebook Profile</th>
                      <th>Website Link</th>
                      <th onClick={() => handleSort("rating")} style={{ cursor: 'pointer', textAlign: 'center' }}>
                        Rating {sortField === "name" && (sortOrder === "asc" ? "▲" : "▼")}
                      </th>
                      <th>Platform Name</th>
                      <th onClick={() => handleSort("reviews")} style={{ cursor: 'pointer', textAlign: 'center' }}>
                        Reviews {sortField === "reviews" && (sortOrder === "asc" ? "▲" : "▼")}
                      </th>
                      <th>Category</th>
                      <th>Lead Quality</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredResults.length === 0 ? (
                      <tr>
                        <td colSpan="14" style={{ textAlign: 'center', padding: '50px', color: '#6b7280' }}>
                          {results.length === 0 
                            ? "No business listings scoped yet. Set options above and launch the Kimi Swarm."
                            : "No records matching active filters found. Adjust filters to broaden your search."}
                        </td>
                      </tr>
                    ) : (
                      filteredResults.map((item) => (
                        <tr 
                           key={item.id} 
                           className={item.isLead ? `lead-row ${item.leadScore === 'High' ? 'high-score' : ''}` : ""}
                        >
                          <td style={{ fontWeight: 600 }}>{item.name}</td>
                          <td style={{ fontSize: '12px', color: '#d1d5db' }}>{item.address}</td>
                          <td style={{ fontWeight: 500, color: (item.phone && item.phone !== 'Not Listed') ? '#10b981' : '#9ca3af' }}>
                            {(item.phone && item.phone !== 'Not Listed') ? item.phone : <span style={{ color: '#6b7280', fontSize: '11px', fontStyle: 'italic' }}>Not Listed</span>}
                          </td>
                          <td style={{ color: '#fb7185', fontWeight: 500 }}>
                            {(item.email && item.email !== 'Not Listed') ? item.email : <span style={{ color: '#6b7280', fontSize: '11px', fontStyle: 'italic' }}>Not Listed</span>}
                          </td>
                          <td style={{ color: '#06b6d4', fontWeight: 500 }}>
                            {(item.contactPerson && item.contactPerson !== 'N/A' && item.contactPerson !== 'Not Listed') ? item.contactPerson : <span style={{ color: '#6b7280', fontSize: '11px' }}>Not Listed</span>}
                          </td>
                          <td style={{ color: '#ec4899', fontWeight: 500 }}>
                            {item.instagramUrl ? (
                              <a href={item.instagramUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#f472b6', textDecoration: 'none' }}>
                                📸 {item.instagramHandle || '@instagram'}
                              </a>
                            ) : item.instagramHandle && item.instagramHandle !== 'Not Listed' ? (
                              <span style={{ color: '#f472b6' }}>📸 {item.instagramHandle}</span>
                            ) : (
                              <span style={{ color: '#6b7280', fontSize: '11px' }}>Not Listed</span>
                            )}
                          </td>
                          <td style={{ color: '#3b82f6', fontWeight: 500 }}>
                            {item.facebookUrl ? (
                              <a href={item.facebookUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#60a5fa', textDecoration: 'none' }}>
                                👥 {item.facebookHandle || '@facebook'}
                              </a>
                            ) : item.facebookHandle && item.facebookHandle !== 'Not Listed' ? (
                              <span style={{ color: '#60a5fa' }}>👥 {item.facebookHandle}</span>
                            ) : (
                              <span style={{ color: '#6b7280', fontSize: '11px' }}>Not Listed</span>
                            )}
                          </td>
                          <td>
                            {item.hasWebsite && item.website && item.website !== 'Not Listed' ? (
                              <a href={item.website} target="_blank" rel="noopener noreferrer" className="badge web-registered" style={{ textDecoration: 'none' }}>
                                {item.website.replace('https://', '').replace('http://', '').split('/')[0]} 🔗
                              </a>
                            ) : (
                              <span className="badge web-opportunity">Opportunity (Not Listed)</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'center', color: '#fbbf24', fontWeight: 'bold' }}>
                            {item.rating && item.rating > 0 ? `${item.rating} ★` : <span style={{ color: '#6b7280', fontSize: '11px' }}>Unrated</span>}
                          </td>
                          <td>
                            <span className={`badge source-${(item.source || 'Google Maps').toLowerCase().replace(/\s+/g, '')}`}>
                              {item.source || 'Google Maps'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 'bold' }}>{item.reviews}</td>
                          <td>{item.category}</td>
                          <td>
                            <span className={`badge score-${item.leadScore.toLowerCase()}`}>
                              {item.isLead ? `${item.leadScore} Lead` : 'Registered'}
                            </span>
                          </td>
                          <td>
                            {item.isLead ? (
                              <button 
                                className="pitch-btn"
                                onClick={() => handleGeneratePitch(item)}
                              >
                                📧 Get Pitch
                              </button>
                            ) : (
                              <span style={{ color: '#4b5563', fontSize: '11px' }}>N/A</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

      </div>
        </>
      )}

      {/* TAB 2: SITE-BASED SCRAPER */}
      {activeMode === 'site' && (
        <div className="tab-contents-container">
          <SiteScraperPage showToast={showToast} />
        </div>
      )}

      {/* AI Pitch Modal Drawer */}
      {activePitch && (
        <div className="modal-overlay">
          <div className="modal-content-glass">
            <div className="modal-header">
              <h3>AI-Generated Sales Pitch for {activePitch.name}</h3>
              <button className="close-btn" onClick={() => setActivePitch(null)}>&times;</button>
            </div>
            
            <div className="modal-body">
              {isGeneratingPitch ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#9ca3af' }}>
                  <span className="spinner" style={{ display: 'block', margin: '0 auto 12px' }}></span>
                  Orchestrator AI is compiling reviews analysis and drafting email proposal...
                </div>
              ) : (
                <>
                  <p style={{ fontSize: '12px', color: '#9ca3af', marginBottom: '12px' }}>
                    Copy this high-converting email template and customize the brackets. It is tailored to address the high review trust of this business:
                  </p>
                  <pre className="pitch-pre">{generatedPitchText}</pre>
                </>
              )}
            </div>

            <div className="modal-footer">
              <button className="secondary-glass-btn" onClick={() => setActivePitch(null)}>
                Close
              </button>
              <button 
                className="primary-glow-btn"
                disabled={isGeneratingPitch || !generatedPitchText}
                onClick={handleCopyPitch}
              >
                📋 Copy Pitch Copy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
