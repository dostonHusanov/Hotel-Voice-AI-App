import {
  ArrowRight,
  CheckCheck,
  Clock3,
  LoaderCircle,
  MessageSquareText,
} from "lucide-react";
import { formatSGD, OrderDTO, OrderStatus } from "@/lib/types";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "New",
  preparing: "Preparing",
  ready: "Ready",
  delivered: "Delivered",
};
const ACTION_LABEL: Record<OrderStatus, string> = {
  pending: "Start preparing",
  preparing: "Mark as ready",
  ready: "Mark as delivered",
  delivered: "",
};

export function receivedTime(iso: string) {
  return new Date(iso).toLocaleString("en-SG", {
    timeZone: "Asia/Singapore",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export default function OrderCard({
  order,
  updating,
  onAdvance,
}: {
  order: OrderDTO;
  updating: boolean;
  onAdvance: (order: OrderDTO) => void;
}) {
  return (
    <article
      className={`order-card status-${order.status}`}
      aria-label={`Room ${order.room_number}, order ${order.id}, ${STATUS_LABEL[order.status]}`}
    >
      <div className="order-card-top">
        <span className="order-id" title={order.id}>
          #{order.id.slice(0, 8).toUpperCase()}
        </span>
        <span className={`status-badge ${order.status}`}>
          <span className="status-dot" />
          {STATUS_LABEL[order.status]}
        </span>
      </div>
      <div className="room-heading">
        <span>ROOM</span>
        <h3>{order.room_number}</h3>
      </div>
      <time className="order-time" dateTime={order.created_at}>
        <Clock3 size={14} />
        {receivedTime(order.created_at)} SGT
      </time>
      <ul className="order-items">
        {order.items.map((item) => (
          <li key={item.id}>
            <span className="item-quantity">
              {item.quantity}
              <span className="sr-only"> ×</span>
            </span>
            <span className="item-name">{item.item_name}</span>
            <span className="item-price">
              {formatSGD(item.line_total_cents)}
            </span>
          </li>
        ))}
      </ul>
      {order.special_instructions ? (
        <div className="order-notes">
          <span>
            <MessageSquareText size={15} />
            Special instructions
          </span>
          <p>{order.special_instructions}</p>
        </div>
      ) : (
        <p className="no-notes">No special instructions</p>
      )}
      <div className="order-bottom">
        <div className="order-total">
          <span>Order total</span>
          <strong>{formatSGD(order.total_cents)}</strong>
        </div>
        {order.status === "delivered" ? (
          <div className="order-complete">
            <CheckCheck size={18} />
            Delivered to room
          </div>
        ) : (
          <button
            className={`button order-action ${order.status}`}
            disabled={updating}
            onClick={() => onAdvance(order)}
            aria-label={`${ACTION_LABEL[order.status]} for room ${order.room_number}`}
          >
            {updating ? (
              <>
                <LoaderCircle className="spin" size={17} />
                Updating…
              </>
            ) : (
              <>
                {ACTION_LABEL[order.status]}
                <ArrowRight size={17} />
              </>
            )}
          </button>
        )}
      </div>
    </article>
  );
}
