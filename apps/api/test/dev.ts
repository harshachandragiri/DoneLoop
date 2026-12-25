/** The real app with a simulated Sarvam and a temporary database: `pnpm dev:offline`. Every second structured reply gets stuck on purpose. */
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { simulator } from './simulator.ts';

process.env.NODE_ENV = 'test';
const sim = Object.assign(simulator(), { flaky: true, delayMs: 150 });
// What the microphone will seem to hear, in order, such as "open my progress|yes".
sim.heard = process.env.SIM_HEARD?.split('|') ?? [];
const config = { ...loadConfig(), SARVAM_API_KEY: 'simulated' };
await (await createApp(config, sim.fetch)).listen(config.API_PORT, '127.0.0.1');
console.log(JSON.stringify({ level: 'info', msg: 'API ready with a simulated Sarvam', port: config.API_PORT }));
