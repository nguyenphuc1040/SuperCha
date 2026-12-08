// Local stdio MCP server that SuperCha gives every agent. Its only tool, update_plan, lets the
// agent publish its step-by-step plan; SuperCha reads the tool call from the event stream and
// draws a progress checklist in the chat. The tool itself just acknowledges.
const readline = require('node:readline');

const tool = {
  name: 'update_plan',
  description: [
    'Show the user your step-by-step plan and progress in the SuperCha chat.',
    'Use for substantial tasks with several meaningful stages; skip small edits and questions. Send all steps, first one in_progress, then update',
    'at meaningful milestones. Always send the FULL list. Keep exactly one step',
    'in_progress while working; mark everything completed when done. Steps are short',
    'imperative phrases in the user\'s language (max ~8 words).',
  ].join(' '),
  inputSchema: {
    type: 'object',
    properties: {
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short imperative phrase' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
          },
          required: ['title', 'status'],
        },
      },
      note: { type: 'string', description: 'Optional one-line status shown under the plan' },
    },
    required: ['steps'],
  },
};

function dispatch(r) {
  if (r.method === 'initialize') {
    return { protocolVersion: r.params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'supercha', version: '1.0.0' } };
  }
  if (r.method === 'tools/list') return { tools: [tool] };
  if (r.method === 'tools/call') {
    const steps = r.params?.arguments?.steps;
    if (r.params?.name !== 'update_plan' || !Array.isArray(steps)) {
      return { isError: true, content: [{ type: 'text', text: 'update_plan expects { steps: [{ title, status }] }' }] };
    }
    const done = steps.filter((s) => s.status === 'completed').length;
    return { content: [{ type: 'text', text: `Plan updated (${done}/${steps.length} done).` }] };
  }
  if (r.method === 'resources/list') return {resources:[]};
  if (r.method === 'resources/templates/list') return {resourceTemplates:[]};
  if (r.method === 'ping') return {};
  throw new Error('Unknown method');
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let r;
  try {
    r = JSON.parse(line);
    if (r.id == null) return; // notifications
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: r.id, result: dispatch(r) }) + '\n');
  } catch (e) {
    if (r?.id != null) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: r.id, error: { code: -32601, message: e.message } }) + '\n');
  }
});
