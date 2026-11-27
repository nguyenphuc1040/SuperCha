// Generic adapter for any other CLI, declared in <project>/.supercha/agents.json:
//   { "mycli": { "label": "My CLI", "command": "mycli", "args": ["run", "{prompt}"], "json": false } }
// Without {prompt} in args, the prompt goes to stdin.
const { safeJson, shortJson } = require('./util.cjs');

const parseRaw = (line) => (line.trim() ? [{ kind: 'text', text: line, delta: true }] : []);

function customAgent(name, def) {
  return {
    name,
    label: def.label || def.command,
    command: def.command,
    strengths: def.strengths || 'custom',
    supportsApprovalUi: false,
    contextMode: 'prepend',
    images: false, // no image input: images are passed as file paths
    ownRuleFiles: [],
    build(prompt) {
      const usesArg = (def.args ?? []).some((a) => a.includes('{prompt}'));
      const args = (def.args ?? []).map((a) => a.replaceAll('{prompt}', prompt));
      return { command: def.command, args, stdin: usesArg ? null : prompt };
    },
    parse: def.json
      ? (l) => { const j = safeJson(l); return j ? [{ kind: 'text', text: j.text ?? j.content ?? shortJson(j) }] : parseRaw(l); }
      : parseRaw,
  };
}

module.exports = { customAgent, parseRaw };
