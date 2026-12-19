'use strict'
const { parentPort } = require('worker_threads')
const { draw, png } = require('./map-draw')
parentPort.on('message', data => {
  const size = (2 * data.r + 1) * data.S
  parentPort.postMessage(png(size, size, draw(data)))
})
