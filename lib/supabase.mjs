import { ApiError } from './http.mjs';

function getConfig() {
    const projectUrl = process.env.SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    if (!projectUrl || !secretKey) {
        throw new ApiError(503, 'Order service is not configured');
    }

    let parsed;
    try {
        parsed = new URL(projectUrl);
    } catch {
        throw new ApiError(503, 'Order service is not configured');
    }
    if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) {
        throw new ApiError(503, 'Order service is not configured');
    }
    return { projectUrl: parsed, secretKey };
}

export async function supabaseRequest(path, options = {}) {
    const { projectUrl, secretKey } = getConfig();
    const url = new URL(`/rest/v1/${path.replace(/^\//, '')}`, projectUrl);
    let response;

    try {
        response = await fetch(url, {
            ...options,
            cache: 'no-store',
            signal: options.signal || AbortSignal.timeout(12_000),
            headers: {
                apikey: secretKey,
                Accept: 'application/json',
                ...options.headers
            }
        });
    } catch {
        throw new ApiError(503, 'Order service is temporarily unavailable');
    }

    if (!response.ok) {
        // Never forward PostgREST response bodies, which can expose schema details.
        throw new ApiError(502, 'Order service request failed');
    }
    if (response.status === 204) return [];

    try {
        return await response.json();
    } catch {
        throw new ApiError(502, 'Order service returned an invalid response');
    }
}
