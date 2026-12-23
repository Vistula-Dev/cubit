// eslint-disable-next-line @typescript-eslint/no-require-imports
const { realpathSync } = require('node:fs')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { tmpdir } = require('node:os')

// The application resolves paths, but the temporary directory can be a link (macOS) or a short name (Windows CI).
const directory = realpathSync.native(tmpdir())
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = directory
