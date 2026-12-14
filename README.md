[![NPM version](https://img.shields.io/npm/v/pws.svg)](https://www.npmjs.com/package/pws)
[![Size](https://img.shields.io/bundlephobia/minzip/pws.svg)](https://bundlephobia.com/package/pws)
[![license](https://img.shields.io/github/license/porsager/pws.svg)](https://github.com/porsager/pws/blob/master/LICENSE)

# 🤝 PWS - PersistentWebSocket

PWS gives you a reconnecting WebSocket for the browser or Node, just by swapping `new WebSocket` for `new PersistentWebSocket`.

It behaves like a regular browser WebSocket, but reconnects automatically with a simple backoff when the connection closes.

## Getting started

```js
import PersistentWebSocket from 'pws'

const pws = new PersistentWebSocket(url)

// Called every time a connection is established
pws.onopen = () => pws.send('Hello')

// Echo messages received
pws.onmessage = event => pws.send('You said: ' + event.data)
```

Everything else works as described for the [browser WebSocket](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/WebSocket).

## Using in Node

PWS also works with the Node WebSocket library [ws](https://github.com/websockets/ws).

```js
import WebSocket from 'ws'
import Pws from 'pws'

const pws = Pws(url, WebSocket)

// as in the browser...
```

PWS is an ES module only. From CommonJS, load it with `const { default: Pws } = await import('pws')`.

With `ws`, the EventEmitter methods `pws.on`, `pws.off` and `pws.once` are available too, and they stay attached across reconnects. In the browser, use `addEventListener` instead.

Options for `ws` itself go in the same options object. See the [ws docs](https://github.com/websockets/ws/blob/master/doc/ws.md#new-websocketaddress-protocols-options) for those.

## Options

```js
Pws(url, [protocols], [WebSocket], [options])
```

| Option | Default | Description |
| --- | --- | --- |
| `pingTimeout` | `false` | Reconnect if no message is received within this many ms. See [Heartbeat](#heartbeat). |
| `connectTimeout` | `10000` | Give up on a connection attempt that hasn't opened within this many ms, and retry. |
| `maxTimeout` | `300000` | Upper limit for the delay between reconnects (5 minutes). |
| `maxRetries` | `0` | Stop reconnecting after this many failed attempts in a row. `0` means never stop. |
| `nextReconnectDelay` | see [Backoff](#backoff) | `retries => ms` to use your own backoff. |
| `onopen`, `onmessage`, `onclose`, `onerror` | | Event handlers, same as setting `pws.onopen` etc. |
| `open`, `message`, `close`, `error` | | Short names for the four handlers above. |

Setting `pws.onopen = fn` later replaces a handler given in the options, just like on a browser WebSocket.

### Dynamic url

`url` can be a function, sync or async, which is called before every connection attempt. That's useful for fetching a fresh auth token:

```js
const pws = new PersistentWebSocket(async () => 'wss://example.com/?token=' + await getToken())
```

If the function throws, the error is passed to `onerror` and PWS retries with the normal backoff.

You can also pass `null` as the url and call `pws.connect(url)` later.

## Heartbeat

A connection can die without either side noticing, for example when a laptop goes to sleep or a NAT drops it. The client then thinks it's connected but never receives anything. The protocol has ping frames for this, but browsers don't let page code send pings or see them arrive, so the client can't detect it on its own.

To handle this, have your server send a message at a regular interval, and tell PWS to reconnect if nothing arrives in time:

```js
new PersistentWebSocket(url, {
  pingTimeout: 30 * 1000 // Reconnect if no message received in 30s
})
```

The server has to send real messages. Protocol-level pings (like `ws.ping()`) are never visible to the client.

## Backoff

The backoff is inspired by [primus](https://github.com/primus/primus) and [this post on exponential backoff](http://dthain.blogspot.com/2009/02/exponential-backoff-in-distributed.html). The delay is a random value between `1.5^retries` and `2 × 1.5^retries` seconds, capped at `maxTimeout`.

The `close` event gets a `reconnectDelay` property with the time until the next attempt, and `pws.retries` holds the number of attempts since the last successful connection.

`pws.readyState` follows the current connection: `CONNECTING` (0) while an attempt is in progress, including while an async `url` function runs, then `OPEN` (1). While PWS waits for the next attempt, and after `pws.close()`, it's `CLOSED` (3).

## Waking up

In the browser, PWS reconnects immediately when the page becomes visible again or the browser reports that it's `online`. It skips any remaining backoff, so a laptop that wakes from sleep is back online in a second or two instead of waiting for the next scheduled attempt. Nothing happens if the connection is already open, or if you closed it yourself.

## Closing

`pws.close()` closes the connection and stops reconnecting. Calling `pws.connect()` afterwards starts it again.
