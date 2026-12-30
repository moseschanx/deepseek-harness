/** Start a packaged Agent Harness, wait for its window, photograph it and stop it again. */

import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { screenshot: { type: 'string' }, seconds: { type: 'string', default: '150' } } })
if (positionals.length !== 1) throw new Error('usage: check-agent-harness-launch.mjs <executable> [--screenshot file.png] [--seconds 150]')
const port = 9333
const windows = process.platform === 'win32'
const executable = resolve(positionals[0])
const child = spawn(executable, [`--remote-debugging-port=${port}`, ...process.platform === 'linux' ? ['--no-sandbox'] : []], {
  cwd: mkdtempSync(join(tmpdir(), 'agent-harness-')), detached: !windows, stdio: ['ignore', 'pipe', 'pipe'],
})
let output = ''
for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-8000) })
let exited
child.once('error', error => { exited = String(error) })
child.once('exit', (code, signal) => { exited = `exit ${code ?? signal}` })
const pause = milliseconds => new Promise(done => setTimeout(done, milliseconds))

async function evaluate(url, calls) {
  const socket = new WebSocket(url)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('cannot reach the window')) })
  try {
    const results = []
    for (const [index, [method, params]] of calls.entries()) {
      results.push(await new Promise((done, fail) => {
        const timer = setTimeout(() => fail(new Error(`${method} timed out`)), 20_000)
        socket.onmessage = event => {
          const message = JSON.parse(event.data)
          if (message.id !== index + 1) return
          clearTimeout(timer)
          if (message.error) fail(new Error(message.error.message)); else done(message.result)
        }
        socket.send(JSON.stringify({ id: index + 1, method, params }))
      }))
    }
    return results
  } finally { socket.close() }
}

let shown
try {
  const deadline = Date.now() + Number(values.seconds) * 1000
  while (!shown && exited === undefined && Date.now() < deadline) {
    await pause(1500)
    const pages = await fetch(`http://127.0.0.1:${port}/json`).then(reply => reply.json()).catch(() => [])
    for (const page of pages.filter(entry => entry.type === 'page')) {
      const [text] = await evaluate(page.webSocketDebuggerUrl, [['Runtime.evaluate', { expression: 'document.title + "\\n" + document.body.innerText', returnByValue: true }]]).catch(() => [])
      const content = text?.result?.value ?? ''
      if (!content.includes('Agent Harness') || content.trim().length < 40) continue
      await pause(2500)
      const [picture] = await evaluate(page.webSocketDebuggerUrl, [['Page.captureScreenshot', { format: 'png' }]]).catch(() => [])
      if (values.screenshot && picture) writeFileSync(values.screenshot, Buffer.from(picture.data, 'base64'))
      shown = content.replaceAll(/\s+/gu, ' ').slice(0, 300)
      break
    }
  }
} finally {
  if (windows) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'])
  else try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
}
if (!shown) {
  console.error(output)
  throw new Error(`Agent Harness did not show its window (${exited ?? `waited ${values.seconds} s`})`)
}
console.log(`Agent Harness window: ${shown}`)
process.exit(0)
