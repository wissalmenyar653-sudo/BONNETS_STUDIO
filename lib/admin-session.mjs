import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError } from './http.mjs';

export const ADMIN_COOKIE = '__Host-bonnets_admin';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function getSessionSecret() {
    const value = process.env.ADMIN_SESSION_SECRET;
    if (!value || Buffer.byteLength(value, 'utf8') < 32) {
        throw new ApiError(503, 'Admin authentication is not configured');
    }
    return value;
}

function signature(payload) {
    return createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
}

function constantTimeStringEqual(supplied, expected) {
    const actualBytes = Buffer.from(String(supplied));
    const expectedBytes = Buffer.from(String(expected));
    const comparisonBytes = Buffer.alloc(expectedBytes.length);
    actualBytes.copy(comparisonBytes, 0, 0, expectedBytes.length);
    return timingSafeEqual(comparisonBytes, expectedBytes) && actualBytes.length === expectedBytes.length;
}

export function verifyAdminPin(pin) {
    const configuredPin = process.env.ADMIN_PIN;
    if (!configuredPin) throw new ApiError(503, 'Admin authentication is not configured');
    return typeof pin === 'string' && constantTimeStringEqual(pin, configuredPin);
}

export function createAdminCookie(now = Date.now()) {
    const payload = Buffer.from(JSON.stringify({
        v: 1,
        iat: Math.floor(now / 1000),
        exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS,
        nonce: randomBytes(16).toString('base64url')
    })).toString('base64url');
    const value = `${payload}.${signature(payload)}`;
    return `${ADMIN_COOKIE}=${value}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}

export function clearAdminCookie() {
    return `${ADMIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

export function hasAdminSession(request, now = Date.now()) {
    const cookieHeader = request.headers.get('cookie') || '';
    const cookie = cookieHeader.split(';').map(part => part.trim())
        .find(part => part.startsWith(`${ADMIN_COOKIE}=`));
    if (!cookie) return false;

    const token = cookie.slice(ADMIN_COOKIE.length + 1);
    const separator = token.lastIndexOf('.');
    if (separator <= 0) return false;
    const payload = token.slice(0, separator);
    const providedSignature = Buffer.from(token.slice(separator + 1));
    const expectedSignature = Buffer.from(signature(payload));
    if (providedSignature.length !== expectedSignature.length ||
        !timingSafeEqual(providedSignature, expectedSignature)) return false;

    try {
        const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        const nowSeconds = Math.floor(now / 1000);
        return claims.v === 1 && Number.isInteger(claims.iat) && Number.isInteger(claims.exp) &&
            claims.iat <= nowSeconds + 60 && claims.exp > nowSeconds &&
            claims.exp - claims.iat <= SESSION_TTL_SECONDS && typeof claims.nonce === 'string';
    } catch {
        return false;
    }
}

export function requireAdmin(request) {
    // Validate configuration even when the request has no cookie.
    getSessionSecret();
    if (!hasAdminSession(request)) throw new ApiError(401, 'Admin session required');
}
