// Starts HireTrack on a port (local development, Render). On Vercel, api/index.js loads app.js instead.
const app = require('./app');
const { log } = require('./log');

const port = process.env.PORT || 4000;
app.listen(port, () => log.info({ msg: 'API running on port ' + port }));
