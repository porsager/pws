export default pws

function pws(url, protocols, WebSocket, options) {
  if (typeof protocols === 'function') {
    typeof WebSocket === 'object' && (options = WebSocket)
    WebSocket = protocols
    protocols = undefined
  }

  if (!Array.isArray(protocols) && typeof protocols === 'object') {
    options = protocols
    protocols = undefined
  }

  if (typeof WebSocket === 'object') {
    options = WebSocket
    WebSocket = undefined
  }

  const browser = typeof window !== 'undefined' && window.WebSocket
  WebSocket = WebSocket || browser
  if (!WebSocket)
    throw new Error('Please supply a websocket library to use')

  options = options || {}
  const emitter = typeof (WebSocket.prototype || {}).on === 'function'

  let connection = null
    , reconnecting = false
    , reconnectTimer = null
    , heartbeatTimer = null
    , openTimer = null
    , connectTimer = null
    , binaryType = null
    , closed = false
    , reconnectDelay = 0
    , attempts = 0
    , connecting = false
    , closeDelay

  const listeners = {}
      , listenerHandlers = {}
      , ons = {}
      , onHandlers = {}
      , get = (key, fallback) => connection ? connection[key] : fallback
      , clear = (...timers) => timers.forEach(clearTimeout)
      , each = (handlers, fn) => Object.keys(handlers).forEach(event => handlers[event].forEach(h => fn(event, h)))

  const pws = {
    CONNECTING: 0,
    OPEN      : 1,
    CLOSING   : 2,
    CLOSED    : 3,
    get readyState() { return connection ? connection.readyState : connecting || !attempts ? 0 : 3 },
    get protocol() { return get('protocol', '') },
    get extensions() { return get('extensions', '') },
    get bufferedAmount() { return get('bufferedAmount', 0) },
    get binaryType() { return get('binaryType', 'blob') },
    set binaryType(type) {
      binaryType = type
      connection && (connection.binaryType = type)
    },
    connect,
    url,
    retries: 0,
    pingTimeout: 'pingTimeout' in options ? options.pingTimeout : false,
    connectTimeout: options.connectTimeout || 10 * 1000,
    maxTimeout: options.maxTimeout || 5 * 60 * 1000,
    maxRetries: options.maxRetries || 0,
    nextReconnectDelay: options.nextReconnectDelay || (retries =>
      Math.min((1 + Math.random()) * Math.pow(1.5, retries) * 1000, pws.maxTimeout)
    ),
    send: function() {
      if (!connection)
        throw new Error('InvalidAccessError')
      connection.send.apply(connection, arguments)
    },
    close: function() {
      clear(reconnectTimer, connectTimer)
      closed = true
      watch(false)
      connection && connection.close.apply(connection, arguments)
    },
    onopen: options.onopen || options.open,
    onmessage: options.onmessage || options.message,
    onclose: options.onclose || options.close,
    onerror: options.onerror || options.error,
    options
  }

  const on = (add, events, handlers, remove) => (event, fn, options) => {
    function handler(e) {
      options && options.once && remove(event, fn)
      event === 'close' && e && typeof e === 'object' && (e.reconnectDelay = closeDelay)
      fn.apply(pws, arguments)
    }

    event in events ? events[event].push(fn) : (events[event] = [fn])
    event in handlers ? handlers[event].push(handler) : (handlers[event] = [handler])
    connection && connection[add](event, handler)
  }

  const off = (remove, events, handlers) => (event, fn) => {
    const index = event in events ? events[event].indexOf(fn) : -1
    if (index === -1)
      return
    connection && connection[remove](event, handlers[event][index])
    events[event].splice(index, 1)
    handlers[event].splice(index, 1)
  }

  const addOn = on('on', ons, onHandlers, (event, fn) => pws.off(event, fn))

  pws.addEventListener = on('addEventListener', listeners, listenerHandlers, (event, fn) => pws.removeEventListener(event, fn))
  pws.removeEventListener = off('removeEventListener', listeners, listenerHandlers)
  pws.off = off('removeListener', ons, onHandlers)
  pws.once = (event, fn) => pws.on(event, fn, { once: true })
  pws.on = (event, fn, options) => {
    if (!emitter)
      throw new Error('pws.on requires an EventEmitter based WebSocket like ws, use addEventListener instead')
    addOn(event, fn, options)
  }

  url && Promise.resolve().then(connect)

  return pws

  async function connect(url) {
    const attempt = ++attempts
    closed = reconnecting = false
    clearTimeout(reconnectTimer)
    watch(true)

    if (connection && connection.readyState !== pws.CLOSED) {
      closed = true
      close(4665, 'Manual connect initiated')
      return connect(url)
    }

    url && (pws.url = url)
    connection = null
    connecting = true
    try {
      url = typeof pws.url === 'function' ? await pws.url(pws) : pws.url
    } catch (error) {
      attempt === attempts && (connecting = false, closed || (emit('error', error, [error]), reconnect()))
      return
    }

    if (attempt !== attempts)
      return
    connecting = false
    connection = browser
      ? protocols ? new WebSocket(url, protocols) : new WebSocket(url)
      : new WebSocket(url, protocols, options)

    clearTimeout(connectTimer)
    connectTimer = setTimeout(() =>
      connection && connection.readyState === pws.CONNECTING && close(4664, 'No open within ' + pws.connectTimeout + 'ms')
    , pws.connectTimeout)

    emitter ? connection.on('error', onerror) : (connection.onerror = onerror)
    connection.onclose = onclose
    connection.onopen = onopen
    connection.onmessage = onmessage
    each(listenerHandlers, (event, handler) => connection.addEventListener(event, handler))
    emitter && each(onHandlers, (event, handler) => connection.on(event, handler))
    binaryType && (connection.binaryType = binaryType)
  }

  function watch(add) {
    const method = add ? 'addEventListener' : 'removeEventListener'
    browser && window[method]('online', wake)
    browser && document[method]('visibilitychange', wake)
  }

  function wake(e) {
    if (closed || !pws.url || (connection && connection.readyState === pws.OPEN))
      return
    if (e.type === 'visibilitychange' && document.visibilityState !== 'visible')
      return
    pws.retries = 0
    connect()
  }

  function onclose(event) {
    event.reconnectDelay = closeDelay = reconnect()
    pws.onclose && pws.onclose.apply(pws, arguments)
    clear(heartbeatTimer, openTimer, connectTimer)
  }

  function onerror() {
    pws.onerror && pws.onerror.apply(pws, arguments)
  }

  function onopen() {
    clearTimeout(connectTimer)
    pws.onopen && pws.onopen.apply(pws, arguments)
    heartbeat()
    openTimer = setTimeout(() => pws.retries = 0, reconnectDelay || 0)
  }

  function onmessage() {
    pws.onmessage && pws.onmessage.apply(pws, arguments)
    heartbeat()
  }

  function heartbeat() {
    clearTimeout(heartbeatTimer)
    pws.pingTimeout && (heartbeatTimer = setTimeout(() =>
      close(4663, 'No heartbeat received within ' + pws.pingTimeout + 'ms')
    , pws.pingTimeout))
  }

  function reconnect() {
    if (closed)
      return
    if (reconnecting)
      return reconnectDelay - (Date.now() - reconnecting)
    if (pws.maxRetries && pws.retries >= pws.maxRetries)
      return
    reconnecting = Date.now()
    reconnectDelay = Math.ceil(pws.nextReconnectDelay(pws.retries++))
    reconnectTimer = setTimeout(connect, reconnectDelay)
    return reconnectDelay
  }

  function close(code, reason) {
    connection.onclose = connection.onopen = connection.onerror = connection.onmessage = null
    each(listenerHandlers, (event, handler) => connection.removeEventListener(event, handler))
    if (emitter) {
      each(onHandlers, (event, handler) => connection.removeListener(event, handler))
      connection.removeListener('error', onerror)
      connection.on('error', () => {})
    }
    connection.close()
    connection = null

    const event = typeof window !== 'undefined' && window.CloseEvent
      ? new window.CloseEvent('close', { wasClean: true, code, reason })
      : Object.assign(new Error(reason), { type: 'close', code, reason })

    onclose(event)
    emit('close', event, [code, reason, closeDelay], true)
  }

  function emit(type, event, args, skipProperty) {
    skipProperty || (pws['on' + type] && pws['on' + type].call(pws, event))
    listenerHandlers[type] && listenerHandlers[type].slice().forEach(handler => handler(event))
    onHandlers[type] && onHandlers[type].slice().forEach(handler => handler.apply(null, args))
  }
}
