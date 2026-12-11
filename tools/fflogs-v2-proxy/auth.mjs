// OAuth authorization code flow with PKCE against FF Logs, plus token storage.
import {createHash, randomBytes} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {config} from './config.mjs'

const base64url = buffer => buffer.toString('base64url')

// state -> code_verifier for logins in progress
const pending = new Map()

export function buildLoginUrl() {
	if (!config.clientId) {
		throw new Error('FFLOGS_CLIENT_ID is not set. Put it in tools/fflogs-v2-proxy/.env')
	}
	const state = base64url(randomBytes(16))
	const verifier = base64url(randomBytes(48))
	const challenge = base64url(createHash('sha256').update(verifier).digest())
	pending.set(state, verifier)

	const url = new URL(config.authorizeUrl)
	url.search = new URLSearchParams({
		client_id: config.clientId,
		redirect_uri: config.redirectUri,
		response_type: 'code',
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256',
	}).toString()
	return url.toString()
}

async function requestToken(params) {
	const body = new URLSearchParams({client_id: config.clientId, ...params})
	if (config.clientSecret) { body.set('client_secret', config.clientSecret) }
	const response = await fetch(config.tokenUrl, {
		method: 'POST',
		headers: {'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json'},
		body,
	})
	const json = await response.json().catch(() => ({}))
	if (!response.ok || !json.access_token) {
		throw new Error(`Token request failed (${response.status}): ${json.error_description ?? json.error ?? 'no detail'}`)
	}
	const token = {
		access_token: json.access_token,
		refresh_token: json.refresh_token ?? null,
		expires_at: json.expires_in ? Date.now() + json.expires_in * 1000 : null,
	}
	saveToken(token)
	return token
}

export async function handleCallback(searchParams) {
	const error = searchParams.get('error')
	if (error) { throw new Error(`FF Logs refused the login: ${error}`) }
	const state = searchParams.get('state')
	const verifier = pending.get(state)
	if (verifier == null) { throw new Error('Unknown or expired login attempt. Open /login again.') }
	pending.delete(state)
	return requestToken({
		grant_type: 'authorization_code',
		code: searchParams.get('code') ?? '',
		redirect_uri: config.redirectUri,
		code_verifier: verifier,
	})
}

function loadToken() {
	try {
		return JSON.parse(readFileSync(config.tokenFile, 'utf8'))
	} catch {
		return null
	}
}

function saveToken(token) {
	writeFileSync(config.tokenFile, JSON.stringify(token, null, '\t'), {mode: 0o600})
}

export class NotLoggedInError extends Error {}

/** Returns a usable access token, refreshing it if it is about to expire. */
export async function getAccessToken() {
	const token = loadToken()
	if (token == null) {
		throw new NotLoggedInError(`Not logged in. Open http://localhost:${config.port}/login`)
	}
	const expiringSoon = token.expires_at != null && token.expires_at < Date.now() + 60_000
	if (!expiringSoon) { return token.access_token }
	if (!token.refresh_token) {
		throw new NotLoggedInError(`Login expired. Open http://localhost:${config.port}/login`)
	}
	const refreshed = await requestToken({grant_type: 'refresh_token', refresh_token: token.refresh_token})
	return refreshed.access_token
}

export function hasToken() {
	return loadToken() != null
}
