import React from 'react';
import { agentMeta } from '../lib/agents.js';

export default function AgentAvatar({ agent, size = 26 }) {
  const m = agentMeta(agent);
  return (
    <span className="avatar" style={{ background: m.color, width: size, height: size, fontSize: size * 0.48 }}>
      {m.short}
    </span>
  );
}
