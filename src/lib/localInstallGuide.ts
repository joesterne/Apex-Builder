export interface CliParseResult {
  port: number;
  host: string;
  open: boolean;
  dev: boolean;
  build: boolean;
}

export const DEFAULT_LOCAL_PORT = 3000;

export function sanitizeLocalPort(rawPort: number): number {
  if (!Number.isFinite(rawPort)) return DEFAULT_LOCAL_PORT;
  const rounded = Math.round(rawPort);
  if (rounded < 1024 || rounded > 65535) return DEFAULT_LOCAL_PORT;
  return rounded;
}

export function parseApexForgeCliArgs(argv: string[]): CliParseResult {
  const result: CliParseResult = {
    port: DEFAULT_LOCAL_PORT,
    host: '127.0.0.1',
    open: false,
    dev: false,
    build: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--open') result.open = true;
    else if (arg === '--dev') result.dev = true;
    else if (arg === '--build') result.build = true;
    else if ((arg === '-p' || arg === '--port') && argv[i + 1]) {
      result.port = sanitizeLocalPort(Number(argv[++i]));
    } else if (arg.startsWith('--port=')) {
      result.port = sanitizeLocalPort(Number(arg.slice('--port='.length)));
    } else if (arg === '--host' && argv[i + 1]) {
      result.host = argv[++i] || '127.0.0.1';
    } else if (arg.startsWith('--host=')) {
      result.host = arg.slice('--host='.length) || '127.0.0.1';
    }
  }

  return result;
}

export function buildLocalCliCommands(port: number): {
  installAndBuild: string;
  globalCliLaunch: string;
  directServerLaunch: string;
} {
  const safePort = sanitizeLocalPort(port);
  return {
    installAndBuild: 'npm install\nnpm run build',
    globalCliLaunch: `npm link\napexforge --port ${safePort} --open`,
    directServerLaunch: `PORT=${safePort} npm start`,
  };
}

export function buildLocalInstallScript(port: number): string {
  const safePort = sanitizeLocalPort(port);
  return `#!/usr/bin/env bash
set -euo pipefail

echo "Installing ApexForge Workbench dependencies..."
npm install

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo "Created .env from .env.example (add your GEMINI_API_KEY if using AI features)."
fi

echo "Building production bundle & offline PWA service worker..."
npm run build

echo "Linking global 'apexforge' command..."
npm link

echo "Starting ApexForge locally at http://127.0.0.1:${safePort}"
apexforge --port ${safePort} --open
`;
}
