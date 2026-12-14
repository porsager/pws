import Pws from '../index.js'
import { WebSocketServer, WebSocket } from 'ws'
import net from 'node:net'
import t from 'sin/test'

const wait = ms => new Promise(r => setTimeout(r, ms))
const open = s => new Promise(r => s.onopen = r)
const closed = s => new Promise(r => s.onclose = r)

function listen() {
  return new Promise((resolve, reject) => {
    const server = new WebSocketServer({ port: 0 })
    server.on('connection', socket => server.s = socket)
    server.on('error', reject)
    server.on('listening', () => resolve(server))
  })
}

async function shutdown(socket, server) {
  socket.close()
  await new Promise(r => server.close(r))
}

function s(fn, options) {
  return async function() {
    const server = await listen()
    const socket = Pws('ws://localhost:' + server.address().port, WebSocket, options)
    socket.server = server
    const x = await (fn.length === 2
      ? new Promise(resolve => fn(socket, () => resolve([true, true])))
      : fn(socket))
    await shutdown(socket, server)
    return x
  }
}

t`onopen`(s((s, done) => s.onopen = done))
t`on(open`(s((s, done) => s.on('open', done)))
t`addEventListener open`(s((s, done) => s.addEventListener('open', done)))
const optionsOpen = () => {}
t`options.open sets onopen`(s(s => [optionsOpen, s.onopen], { open: optionsOpen }))

let optionsOpenCalled = false
t`options.open is replaced by onopen`(s(async s => {
  await open(s)
  return [false, optionsOpenCalled]
}, { open: () => optionsOpenCalled = true }))

t`onmessage`(s((s, done) => (s.onmessage = done, s.onopen = () => s.server.s.send('Hi'))))
t`on(message`(s((s, done) => (s.on('message', done), s.onopen = () => s.server.s.send('Hi'))))
t`addEventListener message`(s((s, done) => (
  s.addEventListener('message', done),
  s.onopen = () => s.server.s.send('Hi')
)))

t`off removes the listener`(s(async s => {
  let count = 0
  const fn = () => count++
  s.on('message', fn)
  s.off('message', fn)
  await open(s)
  s.server.s.send('Hi')
  await wait(50)
  return [0, count]
}))

t`removeEventListener for an unknown event`(() => {
  Pws(null, WebSocket).removeEventListener('nope', () => {})
  return [true, true]
})

t`on throws without an EventEmitter WebSocket`(() => {
  try {
    Pws(null, function WebSocket() {}).on('open', () => {})
  } catch (error) {
    return [true, error.message.includes('addEventListener')]
  }
  return [true, false]
})

t`onclose`(s((s, done) => (
  s.onclose = done,
  s.onopen = () => s.server.s.close()
)))

t`on(close`(s((s, done) => (
  s.on('close', done),
  s.onopen = () => s.server.s.close()
)))

t`addEventListener close`(s((s, done) => (
  s.addEventListener('close', done),
  s.onopen = () => s.server.s.close()
)))

t`reconnects`({ timeout: 8000 }, s(async s => {
  let count = 0
  await new Promise(resolve => {
    s.onopen = () => {
      ++count === 3
        ? resolve()
        : s.server.s.close()
    }
  })
  return [3, count]
}))

t`once fires only once across reconnects`(s(async s => {
  let count = 0
    , opens = 0
  s.once('message', () => count++)
  await new Promise(resolve => s.onopen = () => {
    s.server.s.send('Hi')
    ++opens === 2
      ? setTimeout(resolve, 50)
      : setTimeout(() => s.server.s.close(), 20)
  })
  return [1, count]
}, { nextReconnectDelay: () => 10 }))

t`close event has reconnectDelay`(s(async s => {
  await open(s)
  s.server.s.close()
  const event = await closed(s)
  return [50, event.reconnectDelay]
}, { nextReconnectDelay: () => 50 }))

t`readyState is CLOSED while waiting to reconnect`(s(async s => {
  await open(s)
  s.server.s.close()
  await closed(s)
  return [s.CLOSED, s.readyState]
}, { nextReconnectDelay: () => 1000 }))

t`manual connect does not grow the backoff`(s(async s => {
  await open(s)
  s.connect()
  await open(s)
  return [0, s.retries]
}))

t`close stops reconnecting`(s(async s => {
  let opens = 0
  await open(s)
  s.onopen = () => opens++
  s.close()
  await wait(100)
  return [0, opens]
}, { nextReconnectDelay: () => 10 }))

t`heartbeat timeout reconnects`(s(async s => {
  const event = await closed(s)
  return [4663, event.code]
}, { pingTimeout: 100, nextReconnectDelay: () => 1000 }))

t`connect timeout gives up on a hanging connection`(async() => {
  const sockets = []
  const server = net.createServer(socket => sockets.push(socket)).listen(0)
  await new Promise(r => server.on('listening', r))
  let errors = 0
  const s = Pws('ws://localhost:' + server.address().port, WebSocket, {
    connectTimeout: 100,
    nextReconnectDelay: () => 1000,
    onerror: () => errors++
  })
  const event = await closed(s)
  const state = s.readyState
  s.close()
  sockets.forEach(x => x.destroy())
  await new Promise(r => server.close(r))
  return ['4664 3 0', [event.code, state, errors].join(' ')]
})

t`async url that throws is retried`(async() => {
  const server = await listen()
  let fails = 2
    , errors = 0
  const s = Pws(async() => {
    if (fails-- > 0)
      throw new Error('No token')
    return 'ws://localhost:' + server.address().port
  }, WebSocket, { nextReconnectDelay: () => 10, onerror: () => errors++ })
  await open(s)
  await shutdown(s, server)
  return [2, errors]
})

t`maxRetries stops reconnecting`(async() => {
  const server = await listen()
  const port = server.address().port
  await new Promise(r => server.close(r))
  let closes = 0
  const s = Pws('ws://localhost:' + port, WebSocket, {
    maxRetries: 2,
    nextReconnectDelay: () => 10,
    onerror: () => {}
  })
  await new Promise(r => s.onclose = e => (closes++, e.reconnectDelay === undefined && r()))
  s.close()
  return [3, closes]
})
