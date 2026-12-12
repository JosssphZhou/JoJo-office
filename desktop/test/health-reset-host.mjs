// Run by connection.test.mjs under Electron's own Node (ELECTRON_RUN_AS_NODE): the health check against an office that
// resets the connection after it is made but before the request is written, as one going down does (10-08). The window is
// widened by holding the event loop in the socket's 'connect' event ahead of the client's own listener.
import dc from 'node:diagnostics_channel';
import { isReady } from '../service.mjs';

dc.subscribe('net.client.socket', ({ socket }) => socket.prependListener('connect', () => {
  const until = Date.now() + 200;
  while (Date.now() < until);
}));
let uncaught = null;
process.on('uncaughtException', (error) => { uncaught = `${error.code} ${error.syscall}`; });
const ready = await isReady(process.argv[2]);
await new Promise(resolve => setTimeout(resolve, 300));
process.stdout.write(JSON.stringify({ ready, uncaught }));
