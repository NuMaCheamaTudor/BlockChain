// Loaded only in the Alto child. Its CLI hardcodes 0.0.0.0.
import { Server } from 'node:net'

const listen = Server.prototype.listen
Server.prototype.listen = function (options, ...args) {
  if (typeof options !== 'object' || !options.port) throw Error('Expected TCP listen options')
  return listen.call(this, { ...options, host: '127.0.0.1' }, ...args)
}
