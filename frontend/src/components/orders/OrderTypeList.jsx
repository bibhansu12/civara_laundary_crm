import { orderItemGroups } from '../../utils/constants';

/** Clothes shown on one row. */
const CLOTHES_PER_ROW = 4;

/** What an order holds, for a table cell: each service name, then its clothes, at most four per row. */
export default function OrderTypeList({ order, serviceNames }) {
  return orderItemGroups(order, serviceNames).map(({ service, clothes }, i) => {
    const rows = Array.from(
      { length: Math.ceil(clothes.length / CLOTHES_PER_ROW) },
      (_, r) => clothes.slice(r * CLOTHES_PER_ROW, (r + 1) * CLOTHES_PER_ROW),
    );
    return (
      <div key={i} className="type-group">
        {service && <div className="strong">{service}</div>}
        {rows.map((row, r) => (
          <div key={r}>
            {row.map((name, n) => <span key={n}><span className="type-cloth">{name}{n < row.length - 1 ? ',' : ''}</span>{' '}</span>)}
          </div>
        ))}
      </div>
    );
  });
}
