/*
 * run everything locally, reloading on changes
 */
import { existsSync } from 'fs'

import concurrently from 'concurrently'

import { ensure_db, local_url } from './db.mjs'

ensure_db();

// google sign-in keys go in here; see the readme
if (existsSync('.env')) process.loadEnvFile('.env');

const env = {
  DATABASE_URL: local_url,
  PORT: process.env.PORT ?? '8080',
  // where vite serves the page; sign-in needs to know
  PUBLIC_URL: 'http://localhost:5173',
};

const { result } = concurrently([
  { name: 'server', command: 'tsx watch src/app.ts', env },
  { name: 'ui', command: 'vite', env },
], { killOthersOn: ['failure', 'success'] });

result.catch(() => process.exit(1));
