/**
 * Renders a stunning SVG-based active topology map of the multi-agent swarm.
 * Dynamically layouts sub-agents in a circle around the central orchestrator.
 */
export default function SwarmTopology({ categories, activeAgents, orchestratorStatus }) {
  const width = 600;
  const height = 400;
  const cx = width / 2;
  const cy = height / 2;
  const radius = 140; // Radial distance for category nodes

  const total = categories.length;

  return (
    <div className="topology-container">
      <svg viewBox={`0 0 ${width} ${height}`} className="swarm-svg">
        <defs>
          {/* Glowing Filters */}
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="glow-strong" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="10" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Gradients for active laser connections */}
          <linearGradient id="laser-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#8b5cf6" />
            <stop offset="50%" stopColor="#06b6d4" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>

        {/* 1. Connection lines (Orchestrator to Agents) */}
        {categories.map((cat, index) => {
          const angle = (index * 2 * Math.PI) / total - Math.PI / 2;
          const x = cx + radius * Math.cos(angle);
          const y = cy + radius * Math.sin(angle);
          
          const normCat = cat.toLowerCase().trim();
          // Find if there is an active agent matching this category
          const agentName = Object.keys(activeAgents).find(
            name => activeAgents[name].category.toLowerCase() === normCat
          );
          const agent = agentName ? activeAgents[agentName] : null;
          const isActive = agent && agent.status !== 'idle' && agent.status !== 'completed';
          const isCompleted = agent && agent.status === 'completed';

          let strokeColor = 'rgba(255, 255, 255, 0.1)';
          let strokeWidth = 1.5;
          let isAnimated = false;

          if (isActive) {
            strokeColor = 'url(#laser-gradient)';
            strokeWidth = 2.5;
            isAnimated = true;
          } else if (isCompleted) {
            strokeColor = 'rgba(16, 185, 129, 0.4)'; // Emerald translucent
            strokeWidth = 1.5;
          }

          return (
            <g key={`link-${index}`}>
              <line
                x1={cx}
                y1={cy}
                x2={x}
                y2={y}
                stroke={strokeColor}
                strokeWidth={strokeWidth}
                className={isAnimated ? "laser-line active" : "laser-line"}
              />
              {isActive && (
                <circle
                  cx={x}
                  cy={y}
                  r="4"
                  fill="#06b6d4"
                  filter="url(#glow)"
                >
                  <animateMotion
                    path={`M ${cx} ${cy} L ${x} ${y}`}
                    dur="1.5s"
                    repeatCount="indefinite"
                  />
                </circle>
              )}
            </g>
          );
        })}

        {/* 2. Sub-agent Nodes */}
        {categories.map((cat, index) => {
          const angle = (index * 2 * Math.PI) / total - Math.PI / 2;
          const x = cx + radius * Math.cos(angle);
          const y = cy + radius * Math.sin(angle);
          
          const normCat = cat.toLowerCase().trim();
          const agentName = Object.keys(activeAgents).find(
            name => activeAgents[name].category.toLowerCase() === normCat
          );
          const agent = agentName ? activeAgents[agentName] : null;
          const status = agent ? agent.status : 'idle';

          // Determine visual styling based on agent thread status
          let nodeColor = '#374151'; // Slate gray
          let glowColor = 'transparent';

          if (status === 'planning') {
            nodeColor = '#a855f7'; // Purple
            glowColor = 'rgba(168, 85, 247, 0.6)';
          } else if (status === 'searching') {
            nodeColor = '#3b82f6'; // Blue
            glowColor = 'rgba(59, 130, 246, 0.8)';
          } else if (status === 'parsing' || status === 'filtering') {
            nodeColor = '#06b6d4'; // Cyan/Teal
            glowColor = 'rgba(6, 182, 212, 0.8)';
          } else if (status === 'completed') {
            nodeColor = '#10b981'; // Emerald Green
            glowColor = 'rgba(16, 185, 129, 0.5)';
          }

          return (
            <g key={`node-${index}`} className="agent-node-group">
              {/* Outer pulsing ring for active states */}
              {status !== 'idle' && status !== 'completed' && (
                <circle
                  cx={x}
                  cy={y}
                  r="24"
                  fill="none"
                  stroke={nodeColor}
                  strokeWidth="1.5"
                  className="pulsing-ring"
                />
              )}

              {/* Main Node Body */}
              <circle
                cx={x}
                cy={y}
                r="16"
                fill="#1f2937"
                stroke={nodeColor}
                strokeWidth="2.5"
                style={{ filter: glowColor !== 'transparent' ? 'url(#glow)' : 'none' }}
              />

              {/* Status indicator dot */}
              <circle
                cx={x + 10}
                cy={y - 10}
                r="5"
                fill={nodeColor}
                stroke="#111827"
                strokeWidth="1.5"
              />

              {/* Short Node Label */}
              <text
                x={x}
                y={y + 32}
                textAnchor="middle"
                className="node-text"
                fill={status === 'completed' ? '#a7f3d0' : status !== 'idle' ? '#e5e7eb' : '#9ca3af'}
              >
                {cat.length > 12 ? `${cat.substring(0, 10)}..` : cat}
              </text>
            </g>
          );
        })}

        {/* 3. Central Orchestrator Node */}
        <g className="orchestrator-node-group">
          {/* Glowing background */}
          <circle
            cx={cx}
            cy={cy}
            r="38"
            fill="rgba(139, 92, 246, 0.15)"
            stroke="rgba(139, 92, 246, 0.3)"
            strokeWidth="1"
            style={{ filter: 'url(#glow-strong)' }}
            className={orchestratorStatus === 'completed' ? 'orch-glow completed' : orchestratorStatus !== 'idle' ? 'orch-glow running' : 'orch-glow'}
          />

          {/* Solid Central Circle */}
          <circle
            cx={cx}
            cy={cy}
            r="28"
            fill="#111827"
            stroke={orchestratorStatus === 'completed' ? '#10b981' : orchestratorStatus !== 'idle' ? '#8b5cf6' : '#4b5563'}
            strokeWidth="3.5"
            style={{ filter: 'url(#glow)' }}
          />

          {/* Inner core representation (SVG Brain/Core Icon) */}
          <path
            d={`M ${cx - 8} ${cy - 8} L ${cx + 8} ${cy - 8} L ${cx + 12} ${cy} L ${cx + 8} ${cy + 8} L ${cx - 8} ${cy + 8} L ${cx - 12} ${cy} Z`}
            fill="none"
            stroke={orchestratorStatus === 'completed' ? '#34d399' : orchestratorStatus !== 'idle' ? '#c084fc' : '#9ca3af'}
            strokeWidth="2"
          />
          <circle
            cx={cx}
            cy={cy}
            r="4"
            fill={orchestratorStatus === 'completed' ? '#10b981' : orchestratorStatus !== 'idle' ? '#06b6d4' : '#6b7280'}
          />

          <text
            x={cx}
            y={cy + 48}
            textAnchor="middle"
            className="orchestrator-text"
            fill="#f3f4f6"
          >
            Orchestrator
          </text>
        </g>
      </svg>
    </div>
  );
}
