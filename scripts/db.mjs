/*
 * make sure there's a local database for development and tests
 *
 * this deliberately ignores DATABASE_URL, which your shell might set for some
 * other project.  set ZPY_DATABASE_URL to use your own database instead of the
 * one from compose.yaml.
 */
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'

export const local_url =
  process.env.ZPY_DATABASE_URL || 'postgres://zpy:zpy@localhost:5433/zpy';

export function ensure_db() {
  if (process.env.ZPY_DATABASE_URL) return;

  const { status } = spawnSync(
    'docker', ['compose', 'up', '--detach', '--wait', 'db'],
    { stdio: 'inherit' }
  );
  if (status !== 0) {
    console.error(
      '\ncould not start postgres. is docker running?\n' +
      'you can also set ZPY_DATABASE_URL to use another postgres.'
    );
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) ensure_db();
