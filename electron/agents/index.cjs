// Agent registry. To add a CLI: create agents/<name>.cjs exporting an adapter
// (see claude.cjs for the shape) and list it here.
//
// Adapter shape:
//   name, label, command, supportsApprovalUi, contextMode ('file' | 'acp' | 'prepend'), ownRuleFiles
//   build(prompt, ctx) -> { command, args, stdin }      ctx: cwd, extraDirs, model, effort, sessionId, autonomy, …
//   parse(stdoutLine) -> unified events                 (unused when protocol === 'acp')
//   protocol?: 'acp'
//   listModels?(), resolveModel?(models, model, effort), fetchQuota?(), status?(), setup?: { install, update, login, logout }
const path = require('node:path');
const fsp = require('node:fs/promises');
const { customAgent } = require('./custom.cjs');

const AGENTS = {
  claude: require('./claude.cjs'),
  codex: require('./codex.cjs'),
  antigravity: require('./antigravity.cjs'),
};

/** Built-in agents plus the project's own .supercha/agents.json, if any. */
async function adaptersFor(cwd) {
  if (!cwd) return AGENTS;
  try {
    const defs = JSON.parse(await fsp.readFile(path.join(cwd, '.supercha', 'agents.json'), 'utf8'));
    return { ...AGENTS, ...Object.fromEntries(Object.entries(defs).map(([n, d]) => [n, customAgent(n, d)])) };
  } catch {
    return AGENTS;
  }
}

/** Rule files each agent reads by itself (so we don't send them back to it). */
const OWN_RULES = Object.fromEntries(Object.entries(AGENTS).map(([n, a]) => [n, a.ownRuleFiles ?? []]));

module.exports = { AGENTS, adaptersFor, OWN_RULES };
