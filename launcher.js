const { bootstrap } = require('./launcher/index.js');

bootstrap().catch((err) => {
    console.error('[CRITICAL] Startup failed:', err);
    process.exit(1);
});