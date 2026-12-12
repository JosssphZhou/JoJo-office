// Only the disposable instance imports this simulated robot gateway. It answers the status request the
// real robot corner makes, with one fixed state, so the corner can be photographed in each of them.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** What the gateway says in each state `--robot` names. 离线: the gateway answers, the device is gone. */
const STATES: Record<string, object> = {
  在听: { device: { connected: true, battery_pct: 73 }, gemini: { connected: true }, wake_gate: { state: 'listening' }, audio: { tts_active: false } },
  在说: { device: { connected: true, battery_pct: 73 }, gemini: { connected: true }, wake_gate: { state: 'awake' }, audio: { tts_active: true } },
  待机: { device: { connected: true, battery_pct: 73 }, gemini: { connected: true }, wake_gate: { state: 'sleeping' }, audio: { tts_active: false } },
  离线: { device: { connected: false }, gemini: { connected: false }, wake_gate: { state: 'unknown' }, audio: { tts_active: false } },
};

/** Starts the gateway on a free local port and points this process's robot corner at it. */
export async function verificationRobot(state: string) {
  const body = JSON.stringify(STATES[state] ?? STATES.离线);
  const server = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(body); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.AGENT_OFFICE_ROBOT_STATUS_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/status`;
  return { stop: () => server.close() };
}
