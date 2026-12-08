// Questions asked at the keyboard by the setup scripts. Passwords are not shown while typing.
import readline from 'node:readline'
import { checkOwner } from './livanaSetup.js'

export const ask = (question, { hidden = false } = {}) =>
  new Promise((resolve) => {
    const input = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    if (hidden) {
      process.stdout.write(question)
      input._writeToOutput = () => {}
    }
    input.question(hidden ? '' : question, (answer) => { input.close(); if (hidden) process.stdout.write('\n'); resolve(answer.trim()) })
  })

// Asks until the answer passes.
export const askUntil = async (question, valid, problem, tidy = (v) => v) => {
  for (;;) {
    const answer = tidy(await ask(question))
    if (valid(answer)) return answer
    console.log(problem)
  }
}

export const tidyEmail = (v) => String(v || '').trim().toLowerCase()
export const tidyPhone = (v) => String(v || '').replace(/\D/g, '').slice(-10)
// One check at a time, using the same rules as the setup itself.
export const passes = (field, value) => !checkOwner({ [field]: value }, { needPassword: false }).some((p) => p.startsWith(`OWNER_${field.toUpperCase()}`))

export const newPassword = async (whose) => {
  for (;;) {
    const first = await ask(`Choose the ${whose} password (10 characters or more): `, { hidden: true })
    if (first.length < 10) { console.log('Use at least 10 characters.'); continue }
    if (first === (await ask('Type it again: ', { hidden: true }))) return first
    console.log('The two passwords are different.')
  }
}
