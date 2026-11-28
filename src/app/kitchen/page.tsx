"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  ChefHat,
  CircleCheck,
  ClipboardList,
  ExternalLink,
  History,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import Brand from "@/components/Brand";
import OrderCard, { STATUS_LABEL } from "@/components/kitchen/OrderCard";
import { ALLOWED_STATUS_TRANSITIONS, OrderDTO, OrderStatus } from "@/lib/types";

type Filter = "active" | "all" | OrderStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: "active", label: "All active" },
  { value: "pending", label: "New" },
  { value: "preparing", label: "Preparing" },
  { value: "ready", label: "Ready" },
  { value: "delivered", label: "Delivered" },
];

export default function KitchenDashboardPage() {
  const [auth, setAuth] = useState<"checking" | "signed-out" | "signed-in">(
    "checking",
  );
  const [password, setPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [actionError, setActionError] = useState("");
  const [failedOrder, setFailedOrder] = useState<OrderDTO | null>(null);
  const [updating, setUpdating] = useState<Set<string>>(new Set());
  const [synced, setSynced] = useState<Date | null>(null);
  const [filter, setFilter] = useState<Filter>("active");
  const [view, setView] = useState<"board" | "history">("board");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("oldest");
  const [toast, setToast] = useState("");
  const [sound, setSound] = useState(false);
  const soundRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);
  const knownIds = useRef<Set<string> | null>(null);
  const pending = useRef(new Set<string>());
  const fetchController = useRef<AbortController | null>(null);
  const generation = useRef(0);

  const resetSession = useCallback(() => {
    generation.current++;
    fetchController.current?.abort();
    fetchController.current = null;
    knownIds.current = null;
    setAuth("signed-out");
    setOrders([]);
    setLoaded(false);
    setSynced(null);
    setToast("");
    setFetchError("");
    setActionError("");
    setFailedOrder(null);
    setPassword("");
    setQuery("");
    setFilter("active");
    setView("board");
    setRefreshing(false);
  }, []);

  const playChime = useCallback(() => {
    const ctx = audioRef.current;
    if (!ctx || ctx.state !== "running") return;
    [659.25, 987.77].forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + index * 0.16;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.1, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.6);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.65);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    });
  }, []);

  const fetchOrders = useCallback(async () => {
    if (fetchController.current || pending.current.size) return;
    const controller = new AbortController();
    fetchController.current = controller;
    const version = generation.current;
    setRefreshing(true);
    try {
      const response = await fetch("/api/orders", {
        cache: "no-store",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(12000),
        ]),
      });
      if (response.status === 401) {
        resetSession();
        setAuthError("Your session has ended. Please sign in again.");
        return;
      }
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.orders))
        throw new Error(
          "Orders couldn’t be refreshed. Check your connection and try again.",
        );
      if (version !== generation.current) return;
      const incoming = data.orders as OrderDTO[];
      if (knownIds.current) {
        const newOrders = incoming.filter(
          (order) =>
            !knownIds.current!.has(order.id) && order.status === "pending",
        );
        if (newOrders.length) {
          setToast(
            newOrders.length === 1
              ? `New order for room ${newOrders[0].room_number}.`
              : `${newOrders.length} new orders received.`,
          );
          if (soundRef.current) playChime();
        }
      }
      knownIds.current = new Set(incoming.map((order) => order.id));
      setOrders(incoming);
      setFetchError("");
      setSynced(new Date());
      setLoaded(true);
    } catch {
      if (!controller.signal.aborted && version === generation.current)
        setFetchError(
          "Orders couldn’t be refreshed. Showing the last successful update, if available.",
        );
    } finally {
      if (fetchController.current === controller) {
        fetchController.current = null;
        setRefreshing(false);
      }
    }
  }, [playChime, resetSession]);

  useEffect(() => {
    const controller = new AbortController();
    // Remove credentials saved by the previous dashboard implementation.
    try {
      sessionStorage.removeItem("hv_kitchen_admin_password");
    } catch {
      /* Storage may be disabled. */
    }
    void fetch("/api/admin/login", {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    })
      .then(async (response) => {
        if (response.ok) setAuth("signed-in");
        else {
          setAuth("signed-out");
          if (response.status !== 401)
            setAuthError(
              "Staff access is unavailable. Please contact your hotel administrator.",
            );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAuth("signed-out");
          setAuthError("Couldn’t check your session. Please try signing in.");
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (auth !== "signed-in") return;
    void fetchOrders();
    const timer = setInterval(() => {
      if (!document.hidden) void fetchOrders();
    }, 3000);
    const resume = () => {
      if (!document.hidden) void fetchOrders();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      fetchController.current?.abort();
      fetchController.current = null;
      generation.current++;
    };
  }, [auth, fetchOrders]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(
    () => () => {
      void audioRef.current?.close();
    },
    [],
  );

  async function login(event: FormEvent) {
    event.preventDefault();
    setLoginBusy(true);
    setAuthError("");
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ password }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        setAuthError(
          response.status === 401
            ? "That password isn’t correct. Please try again."
            : "Staff access is unavailable. Contact your hotel administrator.",
        );
        return;
      }
      setPassword("");
      setAuth("signed-in");
    } catch {
      setAuthError("Couldn’t sign in. Check your connection and try again.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function logout() {
    if (pending.current.size) return;
    setLoginBusy(true);
    try {
      const response = await fetch("/api/admin/login", {
        method: "DELETE",
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error();
      resetSession();
    } catch {
      setActionError("Couldn’t sign out. Please try again.");
      setFailedOrder(null);
    } finally {
      setLoginBusy(false);
    }
  }

  async function advance(order: OrderDTO) {
    const next = ALLOWED_STATUS_TRANSITIONS[order.status];
    if (!next || pending.current.has(order.id)) return;
    pending.current.add(order.id);
    setUpdating(new Set(pending.current));
    generation.current++;
    fetchController.current?.abort();
    fetchController.current = null;
    setRefreshing(false);
    const sessionAtStart = auth;
    setActionError("");
    setFailedOrder(null);
    try {
      const response = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ status: next }),
      });
      if (response.status === 401) {
        resetSession();
        setAuthError("Your session has ended. Please sign in again.");
        return;
      }
      const data = await response.json();
      if (!response.ok || !data.success || !data.order) {
        setActionError(
          response.status === 409 || response.status === 400
            ? "This order has changed. Refresh the board before trying again."
            : `Couldn’t update room ${order.room_number}. Please retry.`,
        );
        setFailedOrder(
          response.status === 409 || response.status === 400 ? null : order,
        );
        return;
      }
      if (sessionAtStart === "signed-in") {
        setOrders((current) =>
          current.map((item) => (item.id === order.id ? data.order : item)),
        );
        setToast(
          `Room ${order.room_number} marked ${STATUS_LABEL[next].toLowerCase()}.`,
        );
      }
    } catch {
      setActionError(
        `Couldn’t confirm the update for room ${order.room_number}. Refresh before retrying.`,
      );
      setFailedOrder(null);
    } finally {
      pending.current.delete(order.id);
      setUpdating(new Set(pending.current));
    }
  }

  function changeView(next: "board" | "history") {
    setView(next);
    setFilter(next === "history" ? "all" : "active");
    setQuery("");
  }
  async function toggleSound() {
    if (sound) {
      soundRef.current = false;
      setSound(false);
      return;
    }
    try {
      audioRef.current ??= new AudioContext();
      await audioRef.current.resume();
      soundRef.current = true;
      setSound(true);
      playChime();
    } catch {
      setActionError("Sound alerts aren’t available in this browser.");
    }
  }

  const counts = {
    pending: 0,
    preparing: 0,
    ready: 0,
    delivered: 0,
    active: 0,
    all: orders.length,
  };
  orders.forEach((order) => {
    counts[order.status]++;
    if (order.status !== "delivered") counts.active++;
  });
  const search = query.trim().toLowerCase().replace(/^#/, "");
  const visible = orders
    .filter(
      (order) =>
        (filter === "all" ||
          (filter === "active"
            ? order.status !== "delivered"
            : order.status === filter)) &&
        (!search ||
          order.room_number.toLowerCase().includes(search) ||
          order.id.toLowerCase().includes(search) ||
          order.items.some((item) =>
            item.item_name.toLowerCase().includes(search),
          )),
    )
    .sort(
      (a, b) =>
        (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) *
        (sort === "oldest" ? 1 : -1),
    );

  if (auth !== "signed-in")
    return (
      <div className="login-page">
        <div className="login-brand-panel">
          <Link href="/">
            <Brand operations />
          </Link>
          <div>
            <span className="eyebrow">GRAND HAVEN HOTEL</span>
            <h1>
              Thoughtful service.
              <br />
              <em>Behind every door.</em>
            </h1>
            <p>
              A calmer kitchen starts with a clear view.
              <br />
              Manage your room-service orders in one place.
            </p>
          </div>
          <span className="login-brand-footer">
            HotelVoice AI · Hospitality operations
          </span>
        </div>
        <main id="main-content" className="login-main">
          <Link href="/" className="back-link">
            <ArrowLeft size={17} />
            Back to guest dining
          </Link>
          <div className="login-card">
            <span className="login-lock">
              <LockKeyhole size={26} strokeWidth={1.5} />
            </span>
            <p className="eyebrow">STAFF ACCESS</p>
            <h2>Welcome to the kitchen.</h2>
            <p className="muted">Sign in to manage room-service orders.</p>
            {auth === "checking" ? (
              <div className="login-check" role="status">
                <LoaderCircle className="spin" size={20} />
                Checking your session…
              </div>
            ) : (
              <form onSubmit={login}>
                <label htmlFor="staff-password">Staff password</label>
                <input
                  id="staff-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={authError ? "auth-error" : undefined}
                  placeholder="Enter your staff password"
                />
                {authError && (
                  <p id="auth-error" className="field-error" role="alert">
                    <AlertCircle size={17} />
                    {authError}
                  </p>
                )}
                <button className="button primary" disabled={loginBusy}>
                  {loginBusy ? (
                    <LoaderCircle className="spin" size={18} />
                  ) : (
                    <>
                      <span>Sign in to kitchen</span>
                      <ArrowRight size={18} />
                    </>
                  )}
                </button>
              </form>
            )}
            <p className="login-help">
              Need access? Contact your hotel administrator.
            </p>
          </div>
          <p className="login-footer">
            <LockKeyhole size={14} />
            For authorised hotel staff
          </p>
        </main>
      </div>
    );

  return (
    <div className="kitchen-shell">
      <aside className="kitchen-sidebar">
        <Link href="/kitchen" aria-label="HotelVoice kitchen home">
          <Brand operations />
        </Link>
        <div className="property-label">
          <span className="property-monogram">GH</span>
          <div>
            Grand Haven Hotel<span>Kitchen workspace</span>
          </div>
        </div>
        <p className="sidebar-section-label">OPERATIONS</p>
        <nav aria-label="Kitchen navigation">
          <button
            className={
              view === "board" ? "sidebar-link active" : "sidebar-link"
            }
            onClick={() => changeView("board")}
            aria-current={view === "board" ? "page" : undefined}
          >
            <LayoutGrid size={19} />
            Order board
            <span className="nav-count">{loaded ? counts.active : "—"}</span>
          </button>
          <button
            className={
              view === "history" ? "sidebar-link active" : "sidebar-link"
            }
            onClick={() => changeView("history")}
            aria-current={view === "history" ? "page" : undefined}
          >
            <History size={19} />
            Order history
          </button>
        </nav>
        <div className="sidebar-bottom">
          <Link href="/" className="sidebar-link">
            <ExternalLink size={18} />
            Guest dining page
          </Link>
          <div className="staff-profile">
            <span>
              <ChefHat size={20} />
            </span>
            <div>
              Kitchen team<small>Staff workspace</small>
            </div>
            <button
              aria-label="Sign out"
              onClick={() => void logout()}
              disabled={loginBusy || updating.size > 0}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className="kitchen-content">
        <header className="kitchen-topbar">
          <span className="breadcrumb">
            Operations <span>/</span> <strong>Kitchen</strong>
          </span>
          <div className="topbar-actions">
            <button
              className="button quiet sound-button"
              aria-pressed={sound}
              onClick={() => void toggleSound()}
            >
              {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
              <span>Sound {sound ? "on" : "off"}</span>
            </button>
            <span className="topbar-divider" />
            <span className="staff-avatar">
              <ChefHat size={19} />
            </span>
            <span className="desktop-link">Kitchen team</span>
            <button
              className="mobile-signout button quiet"
              aria-label="Sign out"
              onClick={() => void logout()}
              disabled={loginBusy || updating.size > 0}
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>
        <main id="main-content" className="kitchen-main">
          <div className="dashboard-heading">
            <div>
              <p className="eyebrow">GRAND HAVEN HOTEL</p>
              <h1>{view === "board" ? "Kitchen overview" : "Order history"}</h1>
              <p className="muted">
                {view === "board"
                  ? "Every order, from first request to room delivery."
                  : "All active orders and your 200 most recent deliveries."}
              </p>
            </div>
            <div className="sync-actions">
              <span className={`sync-state${fetchError ? " sync-error" : ""}`}>
                <span className="status-dot" />
                {fetchError
                  ? "Refresh interrupted"
                  : synced
                    ? `Updated ${synced.toLocaleTimeString("en-SG", { timeZone: "Asia/Singapore", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} SGT`
                    : "Connecting…"}
              </span>
              <button
                className="button secondary"
                disabled={refreshing || updating.size > 0}
                onClick={() => void fetchOrders()}
              >
                <RefreshCw size={16} className={refreshing ? "spin" : ""} />
                Refresh
              </button>
            </div>
          </div>
          <div
            className="mobile-view-switch"
            role="group"
            aria-label="Kitchen view"
          >
            <button
              aria-pressed={view === "board"}
              onClick={() => changeView("board")}
            >
              Order board
            </button>
            <button
              aria-pressed={view === "history"}
              onClick={() => changeView("history")}
            >
              Order history
            </button>
            <Link href="/">
              Guest dining <ExternalLink size={14} />
            </Link>
          </div>
          <div className="summary-grid" aria-label="Order summary">
            {[
              { key: "pending", label: "New orders", icon: Bell },
              { key: "preparing", label: "Preparing", icon: ChefHat },
              { key: "ready", label: "Ready to deliver", icon: CircleCheck },
              { key: "delivered", label: "Delivered", icon: CheckCheck },
              { key: "active", label: "Total active", icon: ClipboardList },
            ].map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                className={`summary-card summary-${key}`}
                onClick={() => setFilter(key as Filter)}
                aria-pressed={filter === key}
              >
                <span className="summary-label">
                  {label}
                  <Icon size={19} strokeWidth={1.7} />
                </span>
                <strong>
                  {loaded ? (
                    counts[key as keyof typeof counts]
                  ) : (
                    <span className="skeleton skeleton-number" />
                  )}
                </strong>
                <span className="summary-caption">
                  {key === "active"
                    ? "Awaiting completion"
                    : key === "delivered"
                      ? "Most recent 200"
                      : key === "pending"
                        ? "Waiting for the kitchen"
                        : key === "preparing"
                          ? "In the kitchen"
                          : "Ready for room delivery"}
                </span>
              </button>
            ))}
          </div>
          {fetchError && (
            <div className="alert-banner" role="alert">
              <AlertCircle size={20} />
              <div>
                <strong>We couldn&apos;t refresh the board</strong>
                <p>{fetchError}</p>
              </div>
              <button
                className="button secondary"
                disabled={refreshing || updating.size > 0}
                onClick={() => void fetchOrders()}
              >
                Try again
              </button>
            </div>
          )}
          {actionError && (
            <div className="alert-banner" role="alert">
              <AlertCircle size={20} />
              <div>
                <strong>Action needs attention</strong>
                <p>{actionError}</p>
              </div>
              <button
                className="button secondary"
                disabled={refreshing || updating.size > 0}
                onClick={() => {
                  if (failedOrder) void advance(failedOrder);
                  else {
                    setActionError("");
                    void fetchOrders();
                  }
                }}
              >
                {failedOrder ? "Retry update" : "Refresh board"}
              </button>
              <button
                className="icon-button"
                aria-label="Dismiss error"
                onClick={() => setActionError("")}
              >
                <X size={18} />
              </button>
            </div>
          )}
          <section className="orders-section" aria-labelledby="orders-heading">
            <div className="orders-title">
              <h2 id="orders-heading">
                {view === "board" ? "Room-service orders" : "Order records"}
                <span>{loaded ? visible.length : "—"}</span>
              </h2>
              <span className="orders-hint">
                Automatic refresh every 3 seconds
              </span>
            </div>
            <div className="order-toolbar">
              <div
                className="filter-pills"
                role="group"
                aria-label="Filter by order status"
              >
                {(view === "history"
                  ? [
                      { value: "all" as Filter, label: "All orders" },
                      ...FILTERS,
                    ]
                  : FILTERS
                ).map((option) => (
                  <button
                    key={option.value}
                    className={
                      filter === option.value ? "pill selected" : "pill"
                    }
                    aria-pressed={filter === option.value}
                    onClick={() => setFilter(option.value)}
                  >
                    {option.label}
                    <span>{loaded ? counts[option.value] : "—"}</span>
                  </button>
                ))}
              </div>
              <div className="search-sort">
                <div className="search-field">
                  <Search size={18} />
                  <label className="sr-only" htmlFor="order-search">
                    Search room, order ID, or dish
                  </label>
                  <input
                    id="order-search"
                    type="search"
                    placeholder="Search room, order ID, or dish…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <div className="sort-field">
                  <SlidersHorizontal size={16} />
                  <label className="sr-only" htmlFor="order-sort">
                    Sort orders
                  </label>
                  <select
                    id="order-sort"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="oldest">Oldest first</option>
                    <option value="newest">Newest first</option>
                  </select>
                </div>
              </div>
            </div>
            {!loaded && !fetchError ? (
              <div
                className="orders-grid"
                role="status"
                aria-label="Loading orders"
              >
                {[0, 1, 2].map((i) => (
                  <div className="order-card skeleton-card" key={i}>
                    <div className="skeleton skeleton-short" />
                    <div className="skeleton skeleton-room" />
                    <div className="skeleton" />
                    <div className="skeleton" />
                    <div className="skeleton skeleton-button" />
                  </div>
                ))}
              </div>
            ) : visible.length ? (
              <div className="orders-grid">
                {visible.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    updating={updating.has(order.id)}
                    onAdvance={(order) => void advance(order)}
                  />
                ))}
              </div>
            ) : (
              !fetchError && (
                <div className="empty-state panel kitchen-empty">
                  <span className="empty-icon">
                    <ClipboardList size={30} strokeWidth={1.5} />
                  </span>
                  <h3>
                    {query
                      ? "No matching orders"
                      : filter === "active"
                        ? "The kitchen is all caught up"
                        : "No orders in this view"}
                  </h3>
                  <p>
                    {query
                      ? "Try another room number or order ID, or clear your search."
                      : "New confirmed orders will appear here automatically."}
                  </p>
                  {(query || filter !== "active") && (
                    <button
                      className="button secondary"
                      onClick={() => {
                        setQuery("");
                        setFilter(view === "board" ? "active" : "all");
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              )
            )}
          </section>
          <footer className="kitchen-footer">
            <span>
              <LockKeyhole size={14} />
              Staff workspace · Grand Haven Hotel
            </span>
            <span>HotelVoice AI</span>
          </footer>
        </main>
      </div>
      <div
        className="toast-region"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {toast && (
          <div className="toast">
            <Check size={19} />
            <span>{toast}</span>
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setToast("")}
            >
              <X size={17} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
