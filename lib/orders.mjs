import { ApiError } from './http.mjs';
import { supabaseRequest } from './supabase.mjs';

export const ORDER_STATUSES = [
    'En attente',
    'Confirmée',
    'En livraison',
    'Livrée',
    'Annulée'
];

const PACKS = new Map([
    ['1 Bonnet', { price: 99, count: 1 }],
    ['Pack 2 Bonnets', { price: 179, count: 2 }],
    ['Pack 3 Bonnets', { price: 249, count: 3 }]
]);
const COLORS = new Set(['Brun', 'Blanc', 'Beige']);
const SELECT = 'id,name,phone,city,address,bundle,colors,shipping,total,status,created_at';
const PAGE_SIZE = 500;

function cleanText(value, field, maxLength, { required = true } = {}) {
    if (typeof value !== 'string') {
        if (!required && value === undefined) return '';
        throw new ApiError(400, `${field} must be text`);
    }
    const result = value.normalize('NFC').trim();
    if ((required && !result) || result.length > maxLength || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(result)) {
        throw new ApiError(400, `${field} is invalid`);
    }
    return result;
}

export function normalizeMoroccanPhone(value) {
    const compact = String(value).replace(/[\s().-]/g, '');
    let national;
    if (/^\+212[5-7]\d{8}$/.test(compact)) national = compact.slice(4);
    else if (/^212[5-7]\d{8}$/.test(compact)) national = compact.slice(3);
    else if (/^0[5-7]\d{8}$/.test(compact)) national = compact.slice(1);
    else if (/^[5-7]\d{8}$/.test(compact)) national = compact;
    else throw new ApiError(400, 'phone must be a valid Moroccan number');
    return `+212${national}`;
}

function validateColors(value, expectedCount) {
    const parts = value.split('&').map(part => part.trim().replace(/^Léopard\s+/iu, ''));
    if (parts.length !== expectedCount || parts.some(color => !COLORS.has(color))) {
        throw new ApiError(400, 'colors do not match the selected pack');
    }
    return value;
}

export function validateNewOrder(body, now = new Date()) {
    const name = cleanText(body.name, 'name', 120);
    const phone = normalizeMoroccanPhone(cleanText(body.phone, 'phone', 40));
    const city = cleanText(body.city, 'city', 80);
    const allowedCities = new Set(['Casablanca', 'Rabat', 'Marrakech', 'Fès', 'Tanger', 'Agadir', 'Meknès', 'Oujda', 'Kénitra', 'Tétouan', 'Autre']);
    if (!allowedCities.has(city)) throw new ApiError(400, 'city is not supported');

    const address = cleanText(body.address, 'address', 500);
    const bundle = cleanText(body.bundle, 'bundle', 40);
    const pack = PACKS.get(bundle);
    if (!pack) throw new ApiError(400, 'bundle is not supported');
    const colors = validateColors(cleanText(body.colors, 'colors', 100), pack.count);

    // Ignore browser-supplied price, shipping, status, ID, and timestamp.
    return {
        name,
        phone,
        city,
        address,
        bundle,
        colors,
        shipping: 0,
        total: pack.price,
        status: 'En attente',
        created_at: now.toISOString()
    };
}

export function toApiOrder(row) {
    return {
        id: row.id,
        name: row.name,
        phone: row.phone,
        city: row.city,
        address: row.address,
        bundle: row.bundle,
        colors: row.colors,
        shipping: row.shipping,
        total: row.total,
        status: row.status,
        createdAt: row.created_at
    };
}

function buildFilters({ status, q }) {
    const params = new URLSearchParams({ select: SELECT, order: 'created_at.desc' });
    if (status) {
        if (!ORDER_STATUSES.includes(status)) throw new ApiError(400, 'status is invalid');
        params.set('status', `eq.${status}`);
    }
    if (q) {
        const safeQuery = q.normalize('NFC').trim().slice(0, 80)
            .replace(/[^\p{L}\p{N}\s+\-./]/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (safeQuery) {
            const term = `*${safeQuery}*`;
            params.set('or', `(id.ilike.${term},name.ilike.${term},phone.ilike.${term},city.ilike.${term},address.ilike.${term})`);
        }
    }
    return params;
}

export async function listOrders(filters = {}) {
    const params = buildFilters(filters);
    const allRows = [];
    for (let start = 0; ; start += PAGE_SIZE) {
        const headers = { 'Range-Unit': 'items', Range: `${start}-${start + PAGE_SIZE - 1}` };
        const page = await supabaseRequest(`orders?${params}`, { headers });
        if (!Array.isArray(page)) throw new ApiError(502, 'Order service returned invalid orders');
        allRows.push(...page);
        if (page.length < PAGE_SIZE) break;
    }
    return allRows.map(toApiOrder);
}

export async function insertOrder(order) {
    const params = new URLSearchParams({ select: SELECT });
    const rows = await supabaseRequest(`orders?${params}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Prefer: 'return=representation'
        },
        body: JSON.stringify(order)
    });
    if (!Array.isArray(rows) || rows.length !== 1 || !rows[0]?.id) {
        throw new ApiError(502, 'Order service did not return the generated order ID');
    }
    return toApiOrder(rows[0]);
}

function validId(id) {
    if (typeof id !== 'string' || !/^BS-\d{1,12}$/.test(id)) {
        throw new ApiError(400, 'id is invalid');
    }
    return id;
}

export async function updateOrderStatus(id, status) {
    validId(id);
    if (!ORDER_STATUSES.includes(status)) throw new ApiError(400, 'status is invalid');
    const params = new URLSearchParams({ id: `eq.${id}`, select: SELECT });
    const rows = await supabaseRequest(`orders?${params}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ status })
    });
    if (!Array.isArray(rows) || rows.length === 0) throw new ApiError(404, 'Order not found');
    return toApiOrder(rows[0]);
}

export async function deleteOrder(id) {
    validId(id);
    const params = new URLSearchParams({ id: `eq.${id}`, select: 'id' });
    const rows = await supabaseRequest(`orders?${params}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' }
    });
    if (!Array.isArray(rows) || rows.length === 0) throw new ApiError(404, 'Order not found');
}

export function csvCell(value) {
    let text = String(value ?? '');
    if (/^[\s\uFEFF]*[=+\-@]/u.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
}

export function ordersToCsv(orders) {
    const headers = ['ID', 'Date', 'Nom', 'Téléphone', 'Ville', 'Adresse', 'Pack', 'Couleurs', 'Total (DH)', 'Statut'];
    const rows = orders.map(order => [
        order.id,
        order.createdAt ? new Date(order.createdAt).toLocaleString('fr-FR', { timeZone: 'Africa/Casablanca' }) : '',
        order.name,
        order.phone,
        order.city,
        order.address,
        order.bundle,
        order.colors,
        order.total,
        order.status
    ].map(csvCell).join(','));
    return `\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\r\n')}`;
}
