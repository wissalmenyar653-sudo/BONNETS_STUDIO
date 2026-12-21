export class ApiError extends Error {
    constructor(status, message) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

export function json(data, status = 200, headers = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store, max-age=0',
            'X-Content-Type-Options': 'nosniff',
            ...headers
        }
    });
}

export function methodNotAllowed(methods) {
    return json({ success: false, error: 'Method not allowed' }, 405, {
        Allow: methods.join(', ')
    });
}

export async function readJson(request, maxBytes = 16_384) {
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('application/json')) {
        throw new ApiError(415, 'Content-Type must be application/json');
    }

    const contentLength = Number(request.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new ApiError(413, 'Request body is too large');
    }

    const reader = request.body?.getReader();
    if (!reader) throw new ApiError(400, 'Invalid JSON body');
    const chunks = [];
    let size = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
            await reader.cancel();
            throw new ApiError(413, 'Request body is too large');
        }
        chunks.push(value);
    }

    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    let raw;
    try {
        raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        throw new ApiError(400, 'Invalid UTF-8 request body');
    }

    let value;
    try {
        value = JSON.parse(raw);
    } catch {
        throw new ApiError(400, 'Invalid JSON body');
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new ApiError(400, 'JSON body must be an object');
    }
    return value;
}

export function sameOrigin(request) {
    const origin = request.headers.get('origin');
    if (!origin) return false;

    try {
        const originUrl = new URL(origin);
        const forwardedHost = request.headers.get('x-forwarded-host');
        const requestHost = (forwardedHost || new URL(request.url).host).split(',')[0].trim();
        const localHttp = originUrl.protocol === 'http:' &&
            /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(requestHost);
        return originUrl.host.toLowerCase() === requestHost.toLowerCase() &&
            (originUrl.protocol === 'https:' || localHttp);
    } catch {
        return false;
    }
}

export function errorResponse(error) {
    if (error instanceof ApiError) {
        return json({ success: false, error: error.message }, error.status);
    }

    // Do not send database messages, request data, or secrets to the client.
    return json({ success: false, error: 'Service temporarily unavailable' }, 503);
}
