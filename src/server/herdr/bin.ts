// Which `herdr` to run. A plugin's commands are started by herdr itself and get HERDR_BIN_PATH, the
// binary that is running them, which may not be on the PATH of the shell the user started herdr from.

export const herdrBin = (env: NodeJS.ProcessEnv = process.env): string => env.HERDR_BIN_PATH || 'herdr';
