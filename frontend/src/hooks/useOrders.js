import { useEffect, useState } from 'react';
import { getOrders } from '../services/orderService';

export function useOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getOrders({ status })
      .then((res) => active && setOrders(res))
      .catch((err) => active && setError(err.message))
      .finally(() => active && setLoading(false));

    return () => {
      active = false;
    };
  }, [status]);

  return { orders, loading, error, status, setStatus };
}
