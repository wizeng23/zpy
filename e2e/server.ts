/*
 * a real server process that tests can restart
 */
import { spawn, ChildProcess } from 'child_process'
import { once } from 'events'

import { local_url } from '../scripts/db.mjs'

export class Server {
  proc: ChildProcess;

  constructor(
    readonly port: number,
    readonly env: Record<string, string> = {},
  ) {}

  get url() { return `http://localhost:${this.port}`; }

  async start() {
    this.proc = spawn('node', [
      '--import', './e2e/fake-google.mjs',
      'dist/server/main.js',
    ], {
      env: {
        ...process.env,
        DATABASE_URL: local_url,
        PORT: '' + this.port,
        GOOGLE_CLIENT_ID: 'fake-id',
        GOOGLE_CLIENT_SECRET: 'fake-secret',
        ...this.env,
      },
      stdio: process.env.DEBUG ? 'inherit' : 'ignore',
    });

    for (let i = 0; i < 100; ++i) {
      if (this.proc.exitCode !== null) break;
      try {
        if ((await fetch(`${this.url}/healthz`)).ok) return;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('server did not start; set DEBUG=1 to see why');
  }

  async stop(signal: NodeJS.Signals = 'SIGTERM') {
    if (this.proc.exitCode !== null) return;
    this.proc.kill(signal);
    await once(this.proc, 'exit');
  }
}

/*
 * become a guest; returns their cookie
 */
export async function new_guest(url: string): Promise<string> {
  const res = await fetch(`${url}/api/auth/sign-in/anonymous`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: url},
    body: '{}',
  });
  if (!res.ok) throw new Error(`guest sign-in: ${res.status}`);
  return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}
