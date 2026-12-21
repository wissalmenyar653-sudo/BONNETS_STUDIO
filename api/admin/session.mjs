import { ApiError, errorResponse, json, methodNotAllowed, readJson, sameOrigin } from '../../lib/http.mjs';
import {
    ADMIN_COOKIE,
    clearAdminCookie,
    createAdminCookie,
    hasAdminSession,
    verifyAdminPin
} from '../../lib/admin-session.mjs';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;
const loginAttempts = new Map();

function clientKey(request) {
    return (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim().slice(0, 80);
}

function isRateLimited(key, now = Date.now()) {
    const state = loginAttempts.get(key);
    if (!state || state.resetAt <= now) {
        loginAttempts.set(key, { count: 0, resetAt: now + LOGIN_WINDOW_MS });
        return false;
    }
    return state.count >= LOGIN_MAX_ATTEMPTS;
}

function recordFailure(key, now = Date.now()) {
    const state = loginAttempts.get(key);
    if (!state || state.resetAt <= now) {
        loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
        state.count += 1;
    }
}

async function handler(request) {
    try {
        if (request.method === 'POST') {
            if (!sameOrigin(request)) throw new ApiError(403, 'Request origin is not allowed');
            const key = clientKey(request);
            if (isRateLimited(key)) throw new ApiError(429, 'Too many login attempts');
            const body = await readJson(request, 2_048);
            if (!verifyAdminPin(body.pin)) {
                recordFailure(key);
                throw new ApiError(401, 'Invalid admin PIN');
            }
            loginAttempts.delete(key);
            return json({ success: true }, 200, { 'Set-Cookie': createAdminCookie() });
        }

        if (request.method === 'GET') {
            return hasAdminSession(request)
                ? json({ success: true, authenticated: true })
                : json({ success: false, authenticated: false, error: 'Admin session required' }, 401);
        }

        if (request.method === 'DELETE') {
            if (!sameOrigin(request)) throw new ApiError(403, 'Request origin is not allowed');
            return json({ success: true }, 200, { 'Set-Cookie': clearAdminCookie() });
        }

        return methodNotAllowed(['GET', 'POST', 'DELETE']);
    } catch (error) {
        return errorResponse(error);
    }
}

export default { fetch: handler };
