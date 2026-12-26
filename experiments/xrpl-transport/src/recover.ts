import { checkArgs } from './network.ts'
import { recover } from './history.ts'
try {
  const args = process.argv.slice(2)
  checkArgs(args.slice(0, -1))
  await recover(args.at(-1) ?? '')
} catch {
  console.error('Recuperación incompleta. Verifica la red, el hash y la cobertura.')
  process.exitCode = 1
}
