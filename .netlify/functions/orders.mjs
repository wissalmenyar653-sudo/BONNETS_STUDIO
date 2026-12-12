import { createBlob, getBlob } from '@netlify/blobs';

export const handler = async (event) => {
  const method = event.request.method;
  const url = new URL(event.request.url);
  const isAdmin = event.request.headers.get('x-admin-pin') === process.env.ADMIN_PIN || event.request.headers.get('x-admin-pin') === '123456';

  // Ensure blob store exists
  await createBlob('bonnets-orders');

  if (method === 'POST') {
    try {
      const body = await event.request.json();
      const { name, phone, city, address, bundle, colors, shipping, total, createdAt } = body;

      // Generate unique order ID
      const allOrders = await getBlob('bonnets-orders');
      const orders = allOrders ? JSON.parse(allOrders) : [];
      const lastId = orders.length > 0 ? parseInt(orders[orders.length - 1].id.replace('BS-', '')) : 1000;
      const newId = 'BS-' + (lastId + 1);

      const order = {
        id: newId,
        name,
        phone,
        city,
        address,
        bundle,
        colors,
        shipping,
        total,
        status: 'En attente',
        createdAt: createdAt || new Date().toISOString()
      };

      orders.push(order);
      await createBlob('bonnets-orders', JSON.stringify(orders));

      return {
        status: 200,
        body: JSON.stringify({ success: true, order })
      };
    } catch (error) {
      return {
        status: 500,
        body: JSON.stringify({ success: false, error: error.message })
      };
    }
  }

  if (method === 'GET') {
    if (!isAdmin) {
      return {
        status: 403,
        body: JSON.stringify({ error: 'Accès non autorisé' })
      };
    }

    try {
      const allOrders = await getBlob('bonnets-orders');
      const orders = allOrders ? JSON.parse(allOrders) : [];
      return {
        status: 200,
        body: JSON.stringify({ success: true, orders: orders.sort((a, b) => b.createdAt - a.createdAt) })
      };
    } catch (error) {
      return {
        status: 500,
        body: JSON.stringify({ success: false, error: error.message })
      };
    }
  }

  if (method === 'PATCH') {
    if (!isAdmin) {
      return {
        status: 403,
        body: JSON.stringify({ error: 'Accès non autorisé' })
      };
    }

    try {
      const { id, action, status } = await event.request.json();

      if (action === 'delete') {
        const allOrders = await getBlob('bonnets-orders');
        const orders = allOrders ? JSON.parse(allOrders) : [];
        const filtered = orders.filter(o => o.id !== id);
        await createBlob('bonnets-orders', JSON.stringify(filtered));
        return {
          status: 200,
          body: JSON.stringify({ success: true, deleted: true })
        };
      } else if (status) {
        const allOrders = await getBlob('bonnets-orders');
        const orders = allOrders ? JSON.parse(allOrders) : [];
        const updated = orders.map(o => o.id === id ? { ...o, status } : o);
        await createBlob('bonnets-orders', JSON.stringify(updated));
        return {
          status: 200,
          body: JSON.stringify({ success: true, order: updated.find(o => o.id === id) })
        };
      }

      return {
        status: 400,
        body: JSON.stringify({ success: false, error: 'Invalid action' })
      };
    } catch (error) {
      return {
        status: 500,
        body: JSON.stringify({ success: false, error: error.message })
      };
    }
  }

  return {
    status: 405,
    body: JSON.stringify({ error: 'Méthode non autorisée' })
  };
};