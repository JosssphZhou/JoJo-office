import path from 'node:path';

export function awayConfig(env: NodeJS.ProcessEnv = process.env) {
  const file = env.AGENT_OFFICE_PRESENCE_FILE;
  const name = env.AGENT_OFFICE_KING;
  return file && name ? { file, name, automation: env.AGENT_OFFICE_AUTOMATION_MARK || path.join(path.dirname(file), '自动验收中') } : undefined;
}
