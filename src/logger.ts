type Level = 'debug' | 'info' | 'warn' | 'error'
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 }
let threshold = ORDER.info

export function setLogLevel(level: string): void {
  if (level in ORDER) threshold = ORDER[level as Level]
}

function emit(level: Level, args: unknown[]): void {
  if (ORDER[level] < threshold) return
  const stamp = new Date().toISOString()
  // eslint-disable-next-line no-console
  console.log(`${stamp} ${level.toUpperCase().padEnd(5)}`, ...args)
}

export const log = {
  debug: (...a: unknown[]) => emit('debug', a),
  info: (...a: unknown[]) => emit('info', a),
  warn: (...a: unknown[]) => emit('warn', a),
  error: (...a: unknown[]) => emit('error', a),
}
