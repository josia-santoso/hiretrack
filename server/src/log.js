// Structured logs: one JSON object per line on stdout/stderr, with a request id that is also sent to
// the browser (X-Request-Id header, and in 500 error bodies) so a reported error can be found in the log.
// Never log request bodies, query strings, NIKs, phone numbers, emails or tokens here.
const crypto = require('crypto');

function write(level, fields) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, ...fields });
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(line + '\n');
}
const log = {
  info: (fields) => write('info', fields),
  warn: (fields) => write('warn', fields),
  error: (fields) => write('error', fields),
};

// Express middleware: assigns the request id and logs method, route, status and duration when done.
function requestLog(req, res, next) {
  const id = crypto.randomBytes(4).toString('hex');
  const started = process.hrtime.bigint();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  res.on('finish', () => {
    // The matched route pattern (e.g. /api/candidates/:id) keeps ids and search terms out of the log.
    const route = req.route ? req.baseUrl + req.route.path : req.baseUrl || req.path.split('?')[0];
    log[res.statusCode >= 500 ? 'error' : 'info']({
      request_id: id, user_id: req.user?.id, role: req.user?.role, method: req.method, route,
      status: res.statusCode, ms: Number((process.hrtime.bigint() - started) / 1000000n), ...res.locals.logExtra,
    });
  });
  next();
}

module.exports = { log, requestLog };
