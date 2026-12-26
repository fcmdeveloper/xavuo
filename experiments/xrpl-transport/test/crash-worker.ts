import { Wallet } from 'xrpl'
import { Outbox } from '../src/outbox.ts'
import { makePayment } from '../src/payment.ts'

const [file, stage] = process.argv.slice(2)
const box = new Outbox(file)
const id = 'a'.repeat(32)
if (stage === 'enqueue') {
  const sender = Wallet.generate()
  const tx = makePayment(sender.classicAddress, Wallet.generate().classicAddress, 7, 100, '10', Buffer.alloc(64))
  box.enqueue(id, sender.sign(tx), 100)
} else if (stage === 'claim') {
  box.claim(id, 101)
} else throw new Error('Unexpected stage')
process.kill(process.pid, 'SIGKILL')
