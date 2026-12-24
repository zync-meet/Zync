const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref());

/**
 * Stops the server without losing work: no new requests, let go of the live
 * connections (the apps reconnect by themselves), give running requests a
 * moment, then save what is still only in memory.
 */
const drain = async ({ io, server, save, requestTimeoutMs = 8000 }) => {
  // Also closes the HTTP server, and is done when its last request is.
  const closed = io.close();
  server.closeIdleConnections();
  await Promise.race([closed, wait(requestTimeoutMs)]);
  await save();
};

module.exports = { drain };
