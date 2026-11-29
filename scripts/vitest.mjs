// Runs Vitest from a working directory whose Windows drive letter is upper-case.
//
// VS Code terminals open in `c:\…`. Vitest then starts its workers from `c:\…\node_modules\vitest`
// while test files import `vitest` from `C:/…`, so Node loads Vitest twice and every suite fails at
// `describe` ("Cannot read properties of undefined (reading 'config')"). Setting `root` in
// vitest.config.ts does not help: by then Vitest has already loaded itself from the lower-case path.
// See https://github.com/vitest-dev/vitest/issues/5251. On other platforms this only forwards.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const cwd = process.platform === 'win32' ? process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase()) : process.cwd()
const bin = join(cwd, 'node_modules', 'vitest', 'vitest.mjs')
const run = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' })
process.exit(run.status ?? 1)
