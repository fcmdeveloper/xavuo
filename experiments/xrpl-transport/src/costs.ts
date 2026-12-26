import { estimate } from './model.ts'
import { checkArgs } from './network.ts'

try {
  checkArgs(process.argv.slice(2))
  const scenarios = [100, 1000, 10000, 100000].flatMap(users =>
    [256, 1934].map(bytes => {
      const base = estimate(users, 30, bytes, 10)
      return { ...base, averageTps: base.averageTps.toFixed(4),
        highFeeDebitXrp: estimate(users, 30, bytes, 100).monthlyDebitXrp }
    }))
  console.table(scenarios)
} catch {
  console.error('Se requiere --network testnet')
  process.exitCode = 1
}
