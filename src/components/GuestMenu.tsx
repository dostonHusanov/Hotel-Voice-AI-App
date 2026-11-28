"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Coffee,
  RefreshCw,
  Salad,
  UtensilsCrossed,
} from "lucide-react";
import { formatSGD, MenuItemDTO } from "@/lib/types";

const categories = ["All dishes", "Mains", "Sides & Salads", "Beverages"];
const icons = {
  Mains: UtensilsCrossed,
  "Sides & Salads": Salad,
  Beverages: Coffee,
};

export default function GuestMenu() {
  const [items, setItems] = useState<MenuItemDTO[]>([]);
  const [category, setCategory] = useState("All dishes");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/menu?include_unavailable=true", {
        cache: "no-store",
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
          : AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.items))
        throw new Error();
      setItems(data.items);
    } catch {
      if (!signal?.aborted) setError(true);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  const visible =
    category === "All dishes"
      ? items
      : items.filter((item) => item.category === category);

  return (
    <section
      id="menu"
      className="menu-section section-anchor"
      aria-labelledby="menu-title"
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">FRESH FROM OUR KITCHEN</p>
          <h2 id="menu-title" className="serif-heading">
            Something for every appetite.
          </h2>
          <p className="muted">
            Choose your favourites, then tell James what you&apos;d like.
          </p>
        </div>
        <span className="menu-currency">All prices in SGD</span>
      </div>
      <div className="filter-pills" role="group" aria-label="Menu categories">
        {categories.map((name) => (
          <button
            key={name}
            aria-pressed={category === name}
            onClick={() => setCategory(name)}
            className={category === name ? "pill selected" : "pill"}
          >
            {name}
          </button>
        ))}
      </div>
      {loading ? (
        <div className="menu-grid" role="status" aria-label="Loading menu">
          {[0, 1, 2].map((i) => (
            <div key={i} className="menu-card skeleton-card">
              <div className="skeleton skeleton-title" />
              <div className="skeleton" />
              <div className="skeleton skeleton-short" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="empty-state panel">
          <AlertCircle size={28} />
          <h3>We couldn&apos;t load the menu</h3>
          <p>
            Please try again, or contact reception for help with your order.
          </p>
          <button className="button secondary" onClick={() => void load()}>
            <RefreshCw size={16} />
            Retry menu
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty-state panel">
          <UtensilsCrossed size={28} />
          <h3>No dishes available here yet</h3>
          <p>
            {items.length
              ? "Try another category."
              : "Please contact reception for today’s dining options."}
          </p>
        </div>
      ) : (
        <div className="menu-grid">
          {visible.map((item) => {
            const Icon = icons[item.category] || UtensilsCrossed;
            return (
              <article
                className={`menu-card${item.available ? "" : " unavailable"}`}
                key={item.id}
              >
                <div className="menu-card-top">
                  <span className="category-icon">
                    <Icon size={21} strokeWidth={1.5} />
                  </span>
                  <span
                    className={`availability ${item.available ? "" : "sold-out"}`}
                  >
                    <span className="status-dot" />
                    {item.available ? "Available" : "Unavailable"}
                  </span>
                </div>
                <div className="menu-item-title">
                  <h3>{item.name}</h3>
                  <span>{formatSGD(item.price_cents)}</span>
                </div>
                <p>{item.description}</p>
                <span className="menu-category">{item.category}</span>
              </article>
            );
          })}
        </div>
      )}
      <div className="menu-footnote">
        <p>
          Prices include applicable taxes and service charges. James confirms
          your total before placing your order.
        </p>
        <a href="#voice">
          Ready to order? <ArrowUpRight size={16} />
        </a>
      </div>
    </section>
  );
}
