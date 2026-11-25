/** Loads .env from the working directory before anything else reads process.env. Import first. */
try { process.loadEnvFile(); } catch { /* no .env, fine */ }
