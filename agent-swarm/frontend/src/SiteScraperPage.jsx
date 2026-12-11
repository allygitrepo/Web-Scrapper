import { useState, useEffect, useRef, useCallback } from 'react';

export default function SiteScraperPage({ showToast }) {
  const [url, setUrl] = useState('');
  const [keyword, setKeyword] = useState('');
  const [maxPages, setMaxPages] = useState('1');

  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState([]);
  const [results, setResults] = useState([]);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [outputFile, setOutputFile] = useState(null);
  const [tableFilter, setTableFilter] = useState('');

  const pollRef = useRef(null);
  const terminalRef = useRef(null);

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [logs]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/site-scraper/status');
      if (!res.ok) return;
      const data = await res.json();
      setStatus(data.status || 'idle');
      setProgress(data.progress || 0);
      setLogs(data.logs || []);
      setResults(data.results || []);
      setElapsedTime(data.elapsedTime || 0);
      setOutputFile(data.outputFile || null);

      if (data.status !== 'running' && pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        if (data.status === 'completed') {
          showToast?.(`Extracted ${data.results?.length || 0} items with seller & manufacturer details!`);
        } else if (data.status === 'error') {
          showToast?.(`Scrape failed: ${data.error || 'Unknown error'}`);
        }
      }
    } catch {
      // Ignore transient polling errors
    }
  }, [showToast]);

  useEffect(() => {
    const init = setTimeout(() => {
      fetchStatus();
    }, 0);
    return () => {
      clearTimeout(init);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [fetchStatus]);

  const handleStart = async (e) => {
    e.preventDefault();
    if (!url.trim()) {
      showToast?.('Please enter a website URL.');
      return;
    }

    try {
      const res = await fetch('/api/site-scraper/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
          keyword: keyword.trim(),
          maxPages: maxPages === 'all' ? 'all' : Number(maxPages)
        })
      });
      const data = await res.json();
      if (!data.success) {
        showToast?.(data.message || 'Failed to start scraper.');
        return;
      }

      setStatus('running');
      setProgress(5);
      setLogs([]);
      setResults([]);
      setOutputFile(null);

      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(fetchStatus, 1200);
    } catch {
      showToast?.('Backend unreachable. Make sure server is running on port 8000.');
    }
  };

  const handleStop = async () => {
    try {
      await fetch('/api/site-scraper/stop', { method: 'POST' });
      showToast?.('Stop signal sent. Finishing current step...');
    } catch {
      // Ignore stop request errors
    }
  };

  const handleDownloadExcel = () => {
    window.open('/api/site-scraper/download-excel', '_blank');
  };

  const filteredResults = results.filter((item) => {
    if (!tableFilter.trim()) return true;
    const q = tableFilter.toLowerCase();
    return (
      (item.name || '').toLowerCase().includes(q) ||
      (item.sellerName || '').toLowerCase().includes(q) ||
      (item.sellerRating || '').toLowerCase().includes(q) ||
      (item.sellerTenure || '').toLowerCase().includes(q) ||
      (item.aboutSeller || '').toLowerCase().includes(q) ||
      (item.website || '').toLowerCase().includes(q)
    );
  });

  const hasVal = (v) => v && v !== 'Not Listed' && v !== 'Pending...' && String(v).trim() !== '';
  const dynamicCols = [
    { key: 'sellerName', label: 'Retailer / Seller Name' },
    { key: 'sellerRating', label: 'Seller Rating' },
    { key: 'sellerTenure', label: 'Seller Tenure' },
    { key: 'productsSold', label: 'Products Sold' },
    { key: 'qualityScore', label: 'Quality Score' },
    { key: 'speedScore', label: 'Speed Score' },
    { key: 'productQuality', label: 'Product Quality' },
    { key: 'serviceQuality', label: 'Service Quality' },
    { key: 'aboutSeller', label: 'About Seller' }
  ].filter(col => results.some(r => hasVal(r[col.key])));
  const totalCols = 4 + dynamicCols.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Input Configuration Card */}
      <section className="dashboard-card">
        <div className="card-title-bar">
          <h2>🌐 Website &amp; E-Commerce Retailer Scraper</h2>
          <span className={`badge ${status === 'running' ? 'web-opportunity' : 'web-registered'}`}>
            {status.toUpperCase()}
          </span>
        </div>

        <form onSubmit={handleStart} style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.4fr 170px', gap: '12px', alignItems: 'end' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', color: '#9ca3af', marginBottom: '6px' }}>
                Website / E-Commerce URL *
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.flipkart.com or https://example-store.com"
                disabled={status === 'running'}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: 'rgba(10, 7, 18, 0.7)',
                  color: '#f3f4f6',
                  fontSize: '14px'
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', color: '#9ca3af', marginBottom: '6px' }}>
                Search Keyword
              </label>
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="e.g. Shoes, Cosmetic, Kurtis"
                disabled={status === 'running'}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: 'rgba(10, 7, 18, 0.7)',
                  color: '#f3f4f6',
                  fontSize: '14px'
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', color: '#9ca3af', marginBottom: '6px' }}>
                Pages to Scrape
              </label>
              <select
                value={maxPages}
                onChange={(e) => setMaxPages(e.target.value)}
                disabled={status === 'running'}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: 'rgba(10, 7, 18, 0.9)',
                  color: '#f3f4f6',
                  fontSize: '14px'
                }}
              >
                <option value="1">1 Page</option>
                <option value="2">2 Pages</option>
                <option value="3">3 Pages</option>
                <option value="5">5 Pages</option>
                <option value="15">15 Pages</option>
                <option value="20">20 Pages</option>
                <option value="all">All Found</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '12px', color: '#9ca3af' }}>
              Extracts Product, Price, Retailer/Seller Name, Seller Details, and Manufacturer / Importer Details.
            </span>

            <div style={{ display: 'flex', gap: '10px' }}>
              {status === 'running' ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="btn-launch"
                  style={{ background: 'linear-gradient(135deg, #f43f5e, #e11d48)' }}
                >
                  ⏹ Stop Scrape
                </button>
              ) : (
                <button type="submit" className="btn-launch">
                  🚀 Start Website Scrape
                </button>
              )}

              {outputFile && (
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="btn-download"
                >
                  📥 Download Excel (.xlsx)
                </button>
              )}
            </div>
          </div>
        </form>

        {(status === 'running' || progress > 0) && (
          <div style={{ marginTop: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#9ca3af', marginBottom: '6px' }}>
              <span>Progress: {progress}%</span>
              <span>Elapsed: {elapsedTime}s</span>
            </div>
            <div style={{ width: '100%', height: '8px', background: 'rgba(255,255,255,0.08)', borderRadius: '999px', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${progress}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #8b5cf6, #06b6d4)',
                  transition: 'width 0.3s ease'
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Live Console Logs */}
      <section className="dashboard-card">
        <div className="card-title-bar">
          <h2>📟 Site Scraper Console</h2>
          <span style={{ fontSize: '11px', color: '#06b6d4', fontFamily: 'monospace' }}>
            {logs.length} entries
          </span>
        </div>
        <div
          ref={terminalRef}
          className="console-terminal"
          style={{ maxHeight: '220px', overflowY: 'auto', marginTop: '10px' }}
        >
          {logs.length === 0 ? (
            <div style={{ color: '#6b7280', fontSize: '13px', padding: '12px' }}>
              Enter any website or e-commerce URL + keyword above and click &quot;Start Website Scrape&quot;.
            </div>
          ) : (
            logs.map((log, i) => (
              <div key={i} className={`log-line log-${log.type || 'info'}`}>
                <span className="log-time">[{log.timestamp}]</span>{' '}
                <span className="log-msg">{log.message}</span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Extracted Results Table */}
      <section className="dashboard-card">
        <div className="card-title-bar" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <h2>📊 Extracted Products &amp; Manufacturer / Seller Details ({filteredResults.length})</h2>
          <input
            type="text"
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            placeholder="Filter by product, seller, manufacturer..."
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.12)',
              background: 'rgba(10, 7, 18, 0.7)',
              color: '#f3f4f6',
              fontSize: '13px',
              minWidth: '260px'
            }}
          />
        </div>

        <div className="table-wrapper" style={{ marginTop: '12px' }}>
          <table className="leads-table">
            <thead>
              <tr>
                <th>Product / Item Name</th>
                <th>Price</th>
                {dynamicCols.map(col => (
                  <th key={col.key}>{col.label}</th>
                ))}
                <th>Product / Listing URL</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {filteredResults.length === 0 ? (
                <tr>
                  <td colSpan={totalCols} style={{ textAlign: 'center', padding: '40px', color: '#6b7280' }}>
                    {results.length === 0
                      ? 'No items extracted yet.'
                      : 'No items match your filter.'}
                  </td>
                </tr>
              ) : (
                filteredResults.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>{item.name}</td>
                    <td style={{ color: '#34d399', fontWeight: 600 }}>{item.price || 'Not Listed'}</td>
                    {dynamicCols.map(col => (
                      <td
                        key={col.key}
                        style={{
                          fontSize: '12px',
                          color: col.key === 'sellerName' ? '#c084fc' : '#d1d5db',
                          fontWeight: col.key === 'sellerName' ? 600 : 400
                        }}
                      >
                        {item[col.key] || 'Not Listed'}
                      </td>
                    ))}
                    <td>
                      {item.website && item.website !== 'Not Listed' ? (
                        <a href={item.website} target="_blank" rel="noreferrer" style={{ color: '#22d3ee' }}>
                          {item.website.length > 42 ? item.website.slice(0, 42) + '...' : item.website}
                        </a>
                      ) : (
                        'Not Listed'
                      )}
                    </td>
                    <td>{item.source}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
