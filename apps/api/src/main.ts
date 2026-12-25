import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const app = await createApp(config);
const host = config.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
await app.listen(config.API_PORT, host);
console.log(JSON.stringify({ level: 'info', msg: 'API ready', port: config.API_PORT, database: config.DATABASE_URL ? 'postgres' : 'embedded', sarvamKey: config.SARVAM_API_KEY ? 'set' : 'missing' }));
