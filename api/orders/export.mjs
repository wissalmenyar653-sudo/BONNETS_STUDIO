import { ApiError, errorResponse, methodNotAllowed } from '../../lib/http.mjs';
import { hasAdminSession } from '../../lib/admin-session.mjs';
import { listOrders, ordersToCsv } from '../../lib/orders.mjs';

async function handler(request) {
    try {
        if (request.method !== 'GET') return methodNotAllowed(['GET']);
        if (!hasAdminSession(request)) throw new ApiError(401, 'Admin session required');

        const url = new URL(request.url);
        const orders = await listOrders({
            status: url.searchParams.get('status') || '',
            q: url.searchParams.get('q') || ''
        });
        const date = new Date().toISOString().slice(0, 10);
        return new Response(ordersToCsv(orders), {
            status: 200,
            headers: {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': `attachment; filename="bonnets-orders-${date}.csv"`,
                'Cache-Control': 'no-store, max-age=0',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    } catch (error) {
        return errorResponse(error);
    }
}

export default { fetch: handler };
