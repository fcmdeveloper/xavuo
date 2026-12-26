import { checkArgs, probe } from './network.ts'
try {
  checkArgs(process.argv.slice(2))
  await probe()
} catch {
  console.error('Se requiere --network testnet y al menos un nodo Testnet verificado.')
  process.exitCode = 1
}
