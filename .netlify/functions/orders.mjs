import { getStore } from '@netlify/blobs';

const ADMIN_PIN = process.env.ADMIN_PIN || process.env.ADMIN_PASSWORD || '123456';

function getOrdersStore() {
  return getStore({ name: 'bonnets-orders', consistency: 'strong' });
}

async function getAllOrders() {
  const store = getOrdersStore();
  const data = await store.get('all-orders', { type: 'json' });
  return data || [];
}

async function saveAllOrders(orders) {
  const store = getOrdersStore();
  await store.set('all-orders', JSON.stringify(orders));
}

export const handler = async (event) => {
  const method = event.request.method;
  const url = new URL(event.request.url);
  const pin = event.request.headers.get('x-admin-pin');
  const isAdmin = pin === ADMIN_PIN;

  if (method === 'POST') {
    try {
      const body = await event.request.json();
      const { name, phone, city, address, bundle, colors, shipping, total, createdAt } = body;

      // Generate unique order ID
      const orders = await getAllOrders();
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
      await saveAllOrders(orders);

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
    // Check for export endpoint
    if (url.pathname.endsWith('/export')) {
      if (!isAdmin) {
        return {
          status: 403,
          body: JSON.stringify({ error: 'Accès non autorisé' })
        };
      }

      try {
        const orders = await getAllOrders();
        const sorted = orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        // CSV header
        const headers = ['ID', 'Date', 'Nom', 'Téléphone', 'Ville', 'Adresse', 'Pack', 'Couleurs', 'Total (DH)', 'Statut'];

        // CSV rows
        const rows = sorted.map(order => [
          order.id,
          new Date(order.createdAt).toLocaleString('fr-FR'),
          order.name || '',
          order.phone || '',
          order.city || '',
          order.address || '',
          order.bundle || '',
          order.colors || '',
          order.total,
          order.status
        ].map(field => `"${String(field).replace(/"/g, '""')}"`).join(','));

        const csv = [headers.join(','), ...rows].join('\n');

        return {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="bonnets-orders-${new Date().toISOString().split('T')[0]}.csv"`
          },
          body: csv
        };
      } catch (error) {
        return {
          status: 500,
          body: JSON.stringify({ success: false, error: error.message })
        };
      }
    }

    if (!isAdmin) {
      return {
        status: 403,
        body: JSON.stringify({ error: 'Accès non autorisé' })
      };
    }

    try {
      const orders = await getAllOrders();
      return {
        status: 200,
        body: JSON.stringify({ success: true, orders: orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) })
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
      const { id, action, status: newStatus } = await event.request.json();

      if (action === 'delete') {
        const orders = await getAllOrders();
        const filtered = orders.filter(o => o.id !== id);
        await saveAllOrders(filtered);
        return {
          status: 200,
          body: JSON.stringify({ success: true, deleted: true })
        };
      } else if (newStatus) {
        const orders = await getAllOrders();
        const updated = orders.map(o => o.id === id ? { ...o, status: newStatus } : o);
        await saveAllOrders(updated);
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