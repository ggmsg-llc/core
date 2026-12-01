// Starts an MCP server published as an npm package with `pnpm dlx`, on any OS.
// npx is unusable here (devEngines forbids npm), and on Windows MCP clients cannot spawn the pnpm .cmd shim
// directly, so .mcp.json and .codex/config.toml call `node tools/mcp/dlx.mjs <package@version> [args…]`.
// stdin/stdout are inherited: they carry the MCP stdio protocol.
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('usage: node tools/mcp/dlx.mjs <package@version> [args…]');
  process.exit(2);
}

const child = spawn('pnpm', ['--silent', 'dlx', ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
