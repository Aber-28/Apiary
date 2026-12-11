// The database owns the lease. A local deadline also stops the worker when
// renewal cannot return (for example during a network partition).
export function watchExecutionLease({ startedAt, leaseMs, renew }) {
  const controller = new AbortController();
  const reason = new DOMException('Execution lease could not be confirmed', 'AbortError');
  // Leave time for the CLI's bounded process-group shutdown.
  const usableMs = leaseMs - Math.min(2500, leaseMs / 4);
  let deadline = startedAt + usableMs;
  let heartbeat, expiry, closed = false;

  function close() {
    closed = true;
    clearTimeout(heartbeat);
    clearTimeout(expiry);
  }

  function lose() {
    close();
    controller.abort(reason);
  }

  function check() {
    if (!closed && performance.now() >= deadline) lose();
    controller.signal.throwIfAborted();
  }

  async function heartbeatOnce() {
    const sentAt = performance.now();
    try {
      check();
      const renewed = await renew();
      if (closed) return;
      check();
      if (!renewed) return lose();
      deadline = sentAt + usableMs;
      schedule();
    } catch {
      if (!closed) lose();
    }
  }

  function schedule() {
    clearTimeout(expiry);
    const remaining = deadline - performance.now();
    if (remaining <= 0) return lose();
    expiry = setTimeout(lose, remaining);
    heartbeat = setTimeout(heartbeatOnce, Math.min(leaseMs / 4, remaining / 2));
    expiry.unref();
    heartbeat.unref();
  }

  schedule();
  return { signal: controller.signal, check, close, cancel: lose };
}
