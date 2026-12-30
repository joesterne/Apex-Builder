#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function printHelp() {
  console.log(`ApexForge — Local Salesforce Apex Workbench

Usage:
  apexforge [options]

Options:
  -p, --port <number>   Port to listen on (default: 3000)
      --host <address>  Bind address (default: 127.0.0.1)
      --open            Open ApexForge in your default browser
      --dev             Run in Vite development middleware mode
      --build           Force a fresh production bundle before starting
  -v, --version         Print ApexForge version
  -h, --help            Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    port: Number(process.env.PORT) || 3000,
    host: process.env.HOST || '127.0.0.1',
    open: false,
    dev: false,
    build: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '-v' || arg === '--version') opts.version = true;
    else if (arg === '--open') opts.open = true;
    else if (arg === '--dev') opts.dev = true;
    else if (arg === '--build') opts.build = true;
    else if ((arg === '-p' || arg === '--port') && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        opts.port = parsed;
      }
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        opts.port = parsed;
      }
    } else if (arg === '--host' && argv[i + 1]) {
      opts.host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      opts.host = arg.slice('--host='.length);
    }
  }
  return opts;
}

function openBrowser(url) {
  const platform = process.platform;
  if (platform === 'darwin') {
    spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
  } else if (platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
  } else {
    spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
  }
}

const opts = parseArgs(process.argv.slice(2));

if (opts.help) {
  printHelp();
  process.exit(0);
}

if (opts.version) {
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  console.log(`apexforge v${pkg.version || '1.0.0'}`);
  process.exit(0);
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const distIndex = path.join(projectRoot, 'dist', 'index.html');

if (!opts.dev && (opts.build || !fs.existsSync(distIndex))) {
  console.log('Building ApexForge production bundle...');
  const buildRes = spawnSync(npmCmd, ['run', 'build'], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  if (buildRes.status !== 0) {
    process.exit(buildRes.status ?? 1);
  }
}

const serverEnv = {
  ...process.env,
  NODE_ENV: opts.dev ? 'development' : 'production',
  PORT: String(opts.port),
  HOST: opts.host,
  APP_URL: process.env.APP_URL || `http://${opts.host === '0.0.0.0' ? 'localhost' : opts.host}:${opts.port}`,
};

const child = spawn(process.execPath, [path.join(projectRoot, 'server.ts')], {
  cwd: projectRoot,
  env: serverEnv,
  stdio: ['inherit', 'pipe', 'inherit'],
});

let opened = false;
child.stdout.on('data', (chunk) => {
  const text = chunk.toString();
  process.stdout.write(text);
  if (opts.open && !opened && text.includes('listening on')) {
    opened = true;
    openBrowser(serverEnv.APP_URL);
  }
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
