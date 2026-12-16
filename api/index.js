// Vercel serverless function: every /api/* request is routed here (see vercel.json) and handled by the
// same Express app that runs locally. The website itself is served as static files from client/dist.
module.exports = require('../server/src/app.js');
