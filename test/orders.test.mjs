import test from 'node:test';
import assert from 'node:assert/strict';
import ordersApi from '../api/orders.mjs';
import sessionApi from '../api/admin/session.mjs';
import exportApi from '../api/orders/export.mjs';
import {
    ADMIN_COOKIE,
    createAdminCookie,
    hasAdminSession,
    verifyAdminPin
} from '../lib/admin-session.mjs';
import { ordersToCsv, validateNewOrder } from '../lib/orders.mjs';

// Deliberately synthetic test-only values. No developer or deployment env file is loaded.
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'unit-test-placeholder-not-a-real-key';
process.env.ADMIN_PIN = 'test-only-pin';
process.env.ADMIN_SESSION_SECRET = 'test-only-session-secret-longer-than-32-bytes';

const origin = 'https://bonnets.test';
const now = new Date('2026-01-02T03:04:05.000Z');
const expectedOrder = {
    id: 'BS-1001',
    name: 'Audit Client',
    phone: '+212612345678',
    city: 'Casablanca',
    address: 'Maarif, 1 rue Test',
    bundle: 'Pack 2 Bonnets',
    colors: 'Léopard Beige & Brun',
    shipping: 0,
    total: 179,
    status: 'En attente',
    created_at: now.toISOString()
};

function newRequest(path, { method = 'GET', body, cookie, requestOrigin = origin } = {}) {
    const headers = new Headers();
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (requestOrigin) headers.set('Origin', requestOrigin);
    if (cookie) headers.set('Cookie', cookie);
    return new Request(`${origin}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
    });
}

function databaseRow() {
    return { ...expectedOrder };
}

function withMockFetch(t, implementation) {
    const oldFetch = globalThis.fetch;
    globalThis.fetch = implementation;
    t.after(() => { globalThis.fetch = oldFetch; });
}

test('server validation maps the existing bundle labels to fixed prices', () => {
    const submitted = {
        name: 'Audit Client',
        phone: '06 12 34 56 78',
        city: 'Casablanca',
        address: 'Maarif, 1 rue Test',
        bundle: 'Pack 2 Bonnets',
        colors: 'Léopard Beige & Brun',
        shipping: 900,
        total: 1,
        status: 'Livrée',
        id: 'attacker-value',
        createdAt: '1999-01-01T00:00:00.000Z'
    };
    const result = validateNewOrder(submitted, now);
    assert.equal(result.phone, '+212612345678');
    assert.equal(result.shipping, 0);
    assert.equal(result.total, 179);
    assert.equal(result.status, 'En attente');
    assert.equal(result.created_at, now.toISOString());
    assert.equal('id' in result, false);
    assert.equal('createdAt' in result, false);
    assert.equal(validateNewOrder({ ...submitted, bundle: '1 Bonnet', colors: 'Léopard Brun' }, now).total, 99);
    assert.equal(validateNewOrder({ ...submitted, bundle: 'Pack 3 Bonnets', colors: 'Léopard Brun & Léopard Blanc & Léopard Beige' }, now).total, 249);
    assert.equal(validateNewOrder({ ...submitted, city: 'Fès' }, now).city, 'Fès');
});

test('server validation rejects invalid phone, pack, and color payloads', () => {
    const valid = {
        name: 'Audit Client', phone: '+212612345678', city: 'Casablanca',
        address: 'Maarif, 1 rue Test', bundle: '1 Bonnet', colors: 'Léopard Brun'
    };
    assert.throws(() => validateNewOrder({ ...valid, phone: '12345' }), /Moroccan number/);
    assert.throws(() => validateNewOrder({ ...valid, bundle: 'Custom Pack' }), /bundle/);
    assert.throws(() => validateNewOrder({ ...valid, colors: '<img src=x>' }), /colors/);
});

test('order creation rejects missing and cross-origin request origins', async () => {
    const missingOrigin = await ordersApi.fetch(newRequest('/api/orders', {
        method: 'POST', body: {}, requestOrigin: null
    }));
    const crossOrigin = await ordersApi.fetch(newRequest('/api/orders', {
        method: 'POST', body: {}, requestOrigin: 'https://attacker.test'
    }));
    assert.equal(missingOrigin.status, 403);
    assert.equal(crossOrigin.status, 403);
});

test('JSON reader rejects oversized and invalid UTF-8 request bodies', async () => {
    const oversized = await ordersApi.fetch(new Request(`${origin}/api/orders`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: 'x'.repeat(17_000) })
    }));
    const invalidUtf8 = await ordersApi.fetch(new Request(`${origin}/api/orders`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: new Uint8Array([0xff, 0xfe])
    }));
    assert.equal(oversized.status, 413);
    assert.equal(invalidUtf8.status, 400);
});

test('session cookies are signed, HttpOnly, Secure, SameSite strict, and PIN is not in cookie', () => {
    assert.equal(verifyAdminPin('test-only-pin'), true);
    assert.equal(verifyAdminPin('wrong-pin'), false);
    const setCookie = createAdminCookie(Date.now());
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.match(setCookie, /Path=\//);
    assert.equal(setCookie.includes('test-only-pin'), false);
    const value = setCookie.split(';')[0];
    const request = newRequest('/api/orders', { cookie: value });
    assert.equal(hasAdminSession(request), true);
    assert.equal(hasAdminSession(newRequest('/api/orders', { cookie: `${value}tampered` })), false);
});

test('POST creates an order using server-calculated price and database-generated ID', async t => {
    let requestOptions;
    withMockFetch(t, async (url, options) => {
        requestOptions = { url: new URL(url), options };
        return Response.json([databaseRow()], { status: 201 });
    });

    const response = await ordersApi.fetch(newRequest('/api/orders', {
        method: 'POST',
        body: {
            name: 'Audit Client', phone: '+212612345678', city: 'Casablanca',
            neighborhood: 'Maarif', address: 'Maarif, 1 rue Test',
            bundle: 'Pack 2 Bonnets', colors: 'Léopard Beige & Brun',
            shipping: 999, total: 1, id: 'forged', status: 'Livrée'
        }
    }));
    const payload = await response.json();
    const stored = JSON.parse(requestOptions.options.body);
    assert.equal(response.status, 201);
    assert.equal(payload.order.id, 'BS-1001');
    assert.equal(stored.total, 179);
    assert.equal(stored.shipping, 0);
    assert.equal(stored.status, 'En attente');
    assert.equal('id' in stored, false);
    assert.equal(typeof requestOptions.options.headers.apikey, 'string');
    assert.ok(requestOptions.options.headers.apikey.length > 0);
    assert.equal('Authorization' in requestOptions.options.headers, false);
});

test('GET list requires session and maps created_at to createdAt', async t => {
    let requestedUrl;
    withMockFetch(t, async url => {
        requestedUrl = new URL(url);
        return Response.json([databaseRow()]);
    });

    const denied = await ordersApi.fetch(newRequest('/api/orders'));
    assert.equal(denied.status, 401);

    const cookie = createAdminCookie().split(';')[0];
    const response = await ordersApi.fetch(newRequest('/api/orders?status=Livr%C3%A9e&q=Client', { cookie }));
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.orders[0].createdAt, now.toISOString());
    assert.equal('created_at' in payload.orders[0], false);
    assert.equal(requestedUrl.searchParams.get('status'), 'eq.Livrée');
    assert.match(requestedUrl.searchParams.get('or'), /name\.ilike/);
});

test('PATCH updates an allowed status and DELETE removes only the selected ID', async t => {
    const requests = [];
    withMockFetch(t, async (url, options) => {
        requests.push({ url: new URL(url), options });
        return Response.json(options.method === 'DELETE' ? [{ id: 'BS-1001' }] : [{ ...databaseRow(), status: 'Livrée' }]);
    });
    const cookie = createAdminCookie().split(';')[0];

    const update = await ordersApi.fetch(newRequest('/api/orders', {
        method: 'PATCH', cookie, body: { id: 'BS-1001', status: 'Livrée' }
    }));
    assert.equal(update.status, 200);
    assert.equal(JSON.parse(requests[0].options.body).status, 'Livrée');

    const invalid = await ordersApi.fetch(newRequest('/api/orders', {
        method: 'PATCH', cookie, body: { id: 'BS-1001', status: '<script>' }
    }));
    assert.equal(invalid.status, 400);
    assert.equal(requests.length, 1);

    const deletion = await ordersApi.fetch(newRequest('/api/orders', {
        method: 'DELETE', cookie, body: { id: 'BS-1001' }
    }));
    assert.equal(deletion.status, 200);
    assert.equal(requests[1].options.method, 'DELETE');
    assert.equal(requests[1].url.searchParams.get('id'), 'eq.BS-1001');
});

test('admin session API logs in, validates, rejects cross-origin requests, and logs out', async () => {
    const login = await sessionApi.fetch(newRequest('/api/admin/session', {
        method: 'POST', body: { pin: 'test-only-pin' }
    }));
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie');
    assert.ok(cookie.startsWith(`${ADMIN_COOKIE}=`));

    const sessionValue = cookie.split(';')[0];
    const validation = await sessionApi.fetch(newRequest('/api/admin/session', { cookie: sessionValue }));
    assert.equal(validation.status, 200);
    assert.equal((await validation.json()).authenticated, true);

    const badLogin = await sessionApi.fetch(newRequest('/api/admin/session', {
        method: 'POST', body: { pin: 'incorrect' }
    }));
    assert.equal(badLogin.status, 401);

    const crossOrigin = await sessionApi.fetch(newRequest('/api/admin/session', {
        method: 'POST', body: { pin: 'test-only-pin' }, requestOrigin: 'https://attacker.test'
    }));
    assert.equal(crossOrigin.status, 403);

    const logout = await sessionApi.fetch(newRequest('/api/admin/session', {
        method: 'DELETE', cookie: sessionValue
    }));
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
});

test('CSV export is admin-only and neutralizes spreadsheet formula injection', async t => {
    withMockFetch(t, async () => Response.json([{
        ...databaseRow(),
        name: '=HYPERLINK("https://attacker.test")'
    }]));
    const denied = await exportApi.fetch(newRequest('/api/orders/export'));
    assert.equal(denied.status, 401);

    const cookie = createAdminCookie().split(';')[0];
    const response = await exportApi.fetch(newRequest('/api/orders/export', { cookie }));
    const csv = await response.text();
    assert.equal(response.status, 200);
    assert.match(csv, /'=?HYPERLINK/);
    assert.match(response.headers.get('content-type'), /text\/csv/);
    assert.match(ordersToCsv([{ ...databaseRow(), name: '\t=SUM\(1\)' }]), /'\t=SUM/);
});
