// The source server with live reload on the whole race road (npm run dev alone has the short Horseshoe Bay road).
import { createServer } from 'vite';

process.env.VITE_TCR_ENABLE_WORLD_PILOT = 'handoff';
const at = process.argv.indexOf('--port'), port = at > 0 ? Number(process.argv[at + 1]) : 5173;
const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: at > 0 } });
await server.listen();
server.printUrls();
