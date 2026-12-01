// Read-only Postgres MCP (crystaldba/postgres-mcp, --access-mode=restricted) against the local compose stack.
// The container joins the compose network and reaches the `postgres` service by name; Postgres is not
// published to the host. Start the stack first: cd deploy && docker compose up -d.
// The connection string comes from MCP_DATABASE_URI (defaults to the compose dev credentials) and is passed to
// docker through the environment, never as a command-line argument.
//
// Lifecycle: the server in the container does not exit when the client closes stdin, and on Windows a killed
// wrapper cannot clean up after itself. So each container is named and labelled with this wrapper's PID, is
// removed when stdin ends, and containers left by wrappers that no longer run are removed on the next start.
import { spawn, spawnSync } from 'node:child_process';

const IMAGE = 'crystaldba/postgres-mcp:0.3.0';
const LABEL = 'vectora.mcp=postgres';
const PID_LABEL = 'vectora.mcp.pid';
const NETWORK = process.env['VECTORA_COMPOSE_NETWORK'] ?? 'vectora_default';
const uri =
  process.env['MCP_DATABASE_URI'] ??
  'postgres://vectora:vectora@postgres:5432/vectora';
const name = `vectora-postgres-mcp-${process.pid}`;

const docker = (args) => spawnSync('docker', args, { encoding: 'utf8' });
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

// Containers left behind by wrappers that are gone.
const listed = docker([
  'ps',
  '-a',
  '--filter',
  `label=${LABEL}`,
  '--format',
  `{{.ID}} {{.Label "${PID_LABEL}"}}`,
]);
for (const line of listed.stdout?.split('\n') ?? []) {
  const [id, pid] = line.trim().split(' ');
  if (id && !alive(Number(pid))) docker(['rm', '-f', id]);
}

const child = spawn(
  'docker',
  [
    'run',
    '-i',
    '--rm',
    '--name',
    name,
    '--label',
    LABEL,
    '--label',
    `${PID_LABEL}=${process.pid}`,
    '--network',
    NETWORK,
    '-e',
    'DATABASE_URI',
    IMAGE,
    '--access-mode=restricted',
  ],
  {
    stdio: ['pipe', 'inherit', 'inherit'],
    env: { ...process.env, DATABASE_URI: uri },
  },
);

let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  docker(['rm', '-f', name]);
  process.exit(code);
};

process.stdin.pipe(child.stdin);
process.stdin.on('end', () => stop(0));
child.on('exit', (code, signal) => stop(signal ? 1 : (code ?? 1)));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => stop(1));
