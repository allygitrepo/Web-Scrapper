# Kimi Agent Swarm Leads Finder

An autonomous, multi-agent local business scraping and leads enrichment suite. The system orchestrates multiple specialized AI Category Agents to scan geographical areas, evaluate local business digital footprints, identify website opportunities, and generate tailored sales outreach campaigns.

---

## Table of Contents
1. [System Architecture](#system-architecture)
2. [Prerequisites](#prerequisites)
3. [Setup & Installation](#setup--installation)
4. [Running the Application](#running-the-application)
5. [Operational Guide](#operational-guide)
    - [1. Targeting Scope Selection](#1-targeting-scope-selection)
    - [2. Category Management](#2-category-management)
    - [3. Orchestrating the Swarm](#3-orchestrating-the-swarm)
    - [4. Database Inspection & Filtering](#4-database-inspection--filtering)
    - [5. Personalized AI Outreach Pitches](#5-personalized-ai-outreach-pitches)
    - [6. Exporting Professional Excel Spreadsheets](#6-exporting-professional-excel-spreadsheets)
6. [Key Components & Codebases](#key-components--codebases)

---

## System Architecture

The application is structured into a modern client-server stack:
* **Frontend**: React client compiled with Vite, styled with modern glassmorphic Vanilla CSS. Features real-time state polling, dynamic SVG topology renderings, interactive log feeds, and database dashboards.
* **Backend**: Express API server managing the swarm state, caching databases, executing background asynchronous tasks, and synthesizing reports.
* **Swarm Engine**: Spawns a parallel worker thread model of `CategoryAgent` instances orchestrated by `OrchestratorAgent`. Uses external geographic Overpass APIs equipped with fail-safe database fallback configurations.

---

## Prerequisites

Ensure you have the following installed on your machine:
* **Node.js**: Version 18.0.0 or higher
* **npm**: Version 9.0.0 or higher

---

## Setup & Installation

Follow these steps to configure your environment:

1. **Clone or Open the Workspace**:
   Navigate to your local project directory:
   ```bash
   cd d:/agent-swarm
   ```

2. **Install Dependencies**:
   Install all package dependencies for both the root backend server and the sub-packaged React frontend concurrently:
   ```bash
   npm run install-all
   ```

---

## Running the Application

### Option A: Concurrent Startup (Recommended)
You can start both the backend API server and frontend development server concurrently with a single command:
```bash
npm run dev
```
* **Backend API**: Starts on `http://localhost:8000`
* **Vite React Frontend**: Starts on `http://localhost:5173` (or auto-shifts to `5174` if port 5173 is occupied)

### Option B: Individual Startup

1. **Start Backend Server**:
   ```bash
   npm run server
   ```
2. **Start Frontend Client**:
   ```bash
   npm run dev --prefix frontend
   ```

---

## Operational Guide

### 1. Targeting Scope Selection
* Navigate your browser to the frontend dashboard.
* Under the **Target Location Selection** grid, configure the country, state, and city scope (e.g., *India -> Gujarat -> Jamnagar*).
* The resolved geographic scope will automatically display in cyan (e.g., `Jamnagar, Gujarat, India`).

### 2. Category Management
* The Categories Manager lists all target keywords scheduled for the swarm run.
* **Adding Categories**: Type a custom business sector or niche (e.g., `Brass Industries`) in the input box and click **Add**.
* **Removing Categories**: Click the small cross (`×`) on any badge.
* **Clear All Categories**: Click the red **🗑️ Clear All** button to completely empty the categories list in a single click (available when the swarm is idle).

### 3. Orchestrating the Swarm
* Click the primary **🚀 Launch Swarm** button in the header.
* The application automatically transitions to the **🧬 Swarm Command Center** tab:
  - **Swarm Architecture Visualizer**: An interactive SVG visualizer detailing the active communication nodes of running agents.
  - **Swarm Agent Logs Console**: A retro-themed green terminal streaming logs from the `Orchestrator` and category agents. Click individual tabs to filter logs by agent name.
  - The scraper has a **4-second query timeout safety mechanism**. If the public Overpass API is slow, the agent automatically shifts to local seed databases to ensure the progress bar never hangs.

### 4. Database Inspection & Filtering
* Once the swarm completes, navigate to the **📋 Business Leads Database** tab.
* Use the filtering dashboard to sift through scoped entries:
  - **Search**: Filter listings by name or physical address.
  - **Website Filter**: Toggle between "Show All", "No Website Only (Leads)", and "Registered Websites".
  - **Lead Quality**: View segmented "High", "Medium", or "Low" quality prospects.
  - **Threshold Filters**: Target prospects based on custom minimum review counts, ratings, or phone number presence.

### 5. Personalized AI Outreach Pitches
* Locate entries tagged with green **Lead** badges (businesses with reviews and positive ratings but lacking an official website).
* Click the **📧 Get Pitch** button.
* An interactive modal drawer will open showing a highly personalized, high-converting email proposal. The proposal automatically incorporates:
  - The business's deterministic **Contact Person**.
  - Review volume and average rating statistics.
  - The direct contact number.
  - An outreach value proposition addressing their specific sector.

### 6. Exporting Professional Excel Spreadsheets
* Click **📊 Export to Excel** in the header.
* The backend downloads a professionally styled spreadsheet report (`rajkot_business_leads.xlsx` or location-specific equivalent).
* **Overview Tab**: Displays KPI summary cards (Total Scoped, Registered Websites, Opportunities) and a category-wise breakdown table.
* **Category Tabs**: Separate sheets for each category, styled with corporate blue headers, zebra striping, and conditional formatting highlighting leads in soft green.

---

## Key Components & Codebases

To edit or inspect the underlying logic of the system:

* **Backend Routing**: [server.js](file:///d:/agent-swarm/server/server.js) maps the API endpoints for status polling, starting runs, downloading Excel files, and generating outreach pitches.
* **Swarm Agents**: [agents.js](file:///d:/agent-swarm/server/agents.js) houses the core `BaseAgent`, `CategoryAgent`, and `OrchestratorAgent` classes defining execution state updates.
* **Scraper Engine**: [scraper.js](file:///d:/agent-swarm/server/scraper.js) runs the Overpass query generator, handles deterministic contact name hashing, contains local seed databases, and manages the abort-signal timeouts.
* **Excel Compiler**: [excelGenerator.js](file:///d:/agent-swarm/server/excelGenerator.js) manages workbook generation, column structures, styles, fonts, and conditional highlights.
* **React Dashboard**: [App.jsx](file:///d:/agent-swarm/frontend/src/App.jsx) controls state updates, filter logic, category clearing actions, and layout rendering.
