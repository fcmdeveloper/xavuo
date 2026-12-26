import { checkArgs } from './network.ts'
import { restore } from './scan.ts'

try {
  const args = process.argv.slice(2)
  const compare = args.at(-1) === '--compare'
  if (compare) args.pop()
  checkArgs(args.slice(0, -2))
  await restore(args.at(-2)!, Number(args.at(-1)), compare)
} catch {
  console.error('Restauración incompleta. Revisa la red, el hash inicial y el ledger final.')
  process.exitCode = 1
}
