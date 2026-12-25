import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { SampleService } from './sample/sample.ts';

const config = loadConfig();
const app = await createApp(config);
const host = config.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
// Before listening, so nobody can register one of these addresses first.
if (config.DEMO_PASSWORD) {
  const made = await app.get(SampleService).accounts(config.DEMO_PASSWORD).catch((e: unknown) => {
    console.error(JSON.stringify({ level: 'error', msg: 'Demo accounts were not created', name: e instanceof Error ? e.message : 'unknown' }));
    return [];
  });
  if (made.length) console.log(JSON.stringify({ level: 'info', msg: 'Demo accounts created', accounts: made }));
}
await app.listen(config.API_PORT, host);
console.log(JSON.stringify({ level: 'info', msg: 'API ready', port: config.API_PORT, database: config.DATABASE_URL ? 'postgres' : 'embedded', sarvamKey: config.SARVAM_API_KEY ? 'set' : 'missing' }));
