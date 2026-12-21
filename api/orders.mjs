import { ApiError, errorResponse, json, methodNotAllowed, readJson, sameOrigin } from '../lib/http.mjs';
import { hasAdminSession } from '../lib/admin-session.mjs';
import { deleteOrder, insertOrder, listOrders, updateOrderStatus, validateNewOrder } from '../lib/orders.mjs';

async function requireAdmin(request) {
    // Missing session configuration is reported as a configuration failure, not an auth success.
    if (!hasAdminSession(request)) throw new ApiError(401, 'Admin session required');
}

async function handler(request) {
    try {
        if (request.method === 'POST') {
            if (!sameOrigin(request)) throw new ApiError(403, 'Request origin is not allowed');
            const body = await readJson(request);
            const order = validateNewOrder(body);
            const inserted = await insertOrder(order);
            return json({ success: true, order: inserted }, 201);
        }

        if (request.method === 'GET') {
            await requireAdmin(request);
            const url = new URL(request.url);
            const orders = await listOrders({
                status: url.searchParams.get('status') || '',
                q: url.searchParams.get('q') || ''
            });
            return json({ success: true, orders });
        }

        if (request.method === 'PATCH' || request.method === 'DELETE') {
            if (!sameOrigin(request)) throw new ApiError(403, 'Request origin is not allowed');
            await requireAdmin(request);
            const body = await readJson(request, 4_096);
            if (request.method === 'DELETE') {
                await deleteOrder(body.id);
                return json({ success: true, deleted: true });
            }
            const order = await updateOrderStatus(body.id, body.status);
            return json({ success: true, order });
        }

        return methodNotAllowed(['GET', 'POST', 'PATCH', 'DELETE']);
    } catch (error) {
        return errorResponse(error);
    }
}

export default { fetch: handler };
