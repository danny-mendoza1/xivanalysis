import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

export const ROOT = dirname(fileURLToPath(import.meta.url))

// Minimal .env loader (KEY=value lines), so there are no dependencies.
function loadDotEnv() {
	let text
	try {
		text = readFileSync(join(ROOT, '.env'), 'utf8')
	} catch {
		return
	}
	for (const line of text.split(/\r?\n/)) {
		const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
		if (match == null || line.trim().startsWith('#')) { continue }
		const value = match[2].replace(/^(['"])(.*)\1$/, '$2')
		if (process.env[match[1]] == null) { process.env[match[1]] = value }
	}
}
loadDotEnv()

const port = Number(process.env.PORT ?? 8787)
// Only overridden in tests.
const origin = process.env.FFLOGS_ORIGIN ?? 'https://www.fflogs.com'

export const config = {
	port,
	clientId: process.env.FFLOGS_CLIENT_ID ?? '',
	clientSecret: process.env.FFLOGS_CLIENT_SECRET ?? '',
	redirectUri: process.env.FFLOGS_REDIRECT_URI ?? `http://localhost:${port}/callback`,
	lang: process.env.FFLOGS_LANG ?? 'en',
	tokenFile: join(ROOT, 'tokens.json'),
	authorizeUrl: `${origin}/oauth/authorize`,
	tokenUrl: `${origin}/oauth/token`,
	userApiUrl: `${origin}/api/v2/user`,
}
