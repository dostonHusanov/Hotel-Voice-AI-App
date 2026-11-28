const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");

// Transpile the actual route/lib sources without introducing a second build.
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...args) {
  return resolve.call(
    this,
    id.startsWith("@/") ? path.resolve("src", id.slice(2)) : id,
    ...args,
  );
};
require.extensions[".ts"] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );

process.env.ADMIN_PASSWORD = "test-only-staff-password";
process.env.ELEVENLABS_WEBHOOK_SECRET = "test-only-webhook-secret";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-service-role";
const auth = require("../src/lib/auth.ts");
const lib = require("../src/lib/supabase.ts");
const orders = require("../src/app/api/orders/route.ts");
const calculate = require("../src/app/api/orders/calculate/route.ts");
const status = require("../src/app/api/orders/[id]/route.ts");
const login = require("../src/app/api/admin/login/route.ts");
const menu = require("../src/app/api/menu/route.ts");
const nativeFetch = global.fetch;
let db;
let omitRpc = false;
let simulateRace = false;

// Minimal PostgREST transport backed by real PostgreSQL. No production credentials
// are loaded, and no requests leave the process. Supabase's client is unchanged.
before(async () => {
  db = new PGlite();
  await db.exec(
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;",
  );
  const schema = fs
    .readFileSync("supabase/schema.sql", "utf8")
    .replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', "");
  await db.exec(schema); // gen_random_uuid is built in to modern PostgreSQL.
  global.fetch = async (input, options = {}) => {
    const url = new URL(
      typeof input === "string" ? input : input.url || input.toString(),
    );
    assert.equal(
      url.hostname,
      "database.test",
      "Tests must never reach a real database",
    );
    const route = url.pathname.replace("/rest/v1/", "");
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    const headers = new Headers(options.headers);
    try {
      if (route === "rpc/create_order_atomic") {
        if (omitRpc)
          return Response.json(
            { code: "PGRST202", message: "RPC unavailable" },
            { status: 404 },
          );
        const result = await db.query(
          "SELECT public.create_order_atomic($1,$2,$3,$4,$5::jsonb) AS result",
          [
            body.p_room_number,
            body.p_special_instructions,
            body.p_confirmed,
            body.p_idempotency_key,
            JSON.stringify(body.p_items),
          ],
        );
        return Response.json(result.rows[0].result);
      }
      assert.ok(["orders", "menu_items"].includes(route));
      const args = [];
      const where = [];
      for (const [key, value] of url.searchParams) {
        if (["select", "order", "limit", "offset"].includes(key)) continue;
        assert.ok(
          ["id", "status", "available", "idempotency_key"].includes(key),
        );
        const dot = value.indexOf(".");
        const op = value.slice(0, dot),
          raw = value.slice(dot + 1);
        if (op === "in") {
          args.push(raw.slice(1, -1).split(","));
          where.push(`t.${key} = ANY($${args.length})`);
        } else {
          assert.ok(["eq", "neq"].includes(op));
          args.push(raw);
          where.push(`t.${key} ${op === "eq" ? "=" : "<>"} $${args.length}`);
        }
      }
      const clause = where.length ? ` WHERE ${where.join(" AND ")}` : "";
      if (method === "PATCH") {
        if (simulateRace) {
          simulateRace = false;
          await db.query("UPDATE orders SET status = $1 WHERE id = $2", [
            body.status,
            args[0],
          ]);
        }
        args.push(body.status);
        const changed = await db.query(
          `UPDATE orders t SET status=$${args.length}${clause} RETURNING id`,
          args,
        );
        if (!changed.rows.length) return Response.json(null);
      } else assert.equal(method, "GET");
      const ordering = (url.searchParams.get("order") || "")
        .split(",")
        .filter(Boolean)
        .map((value) => {
          const [field, direction] = value.split(".");
          assert.ok(["created_at", "id", "sort_order"].includes(field));
          return `t.${field} ${direction === "desc" ? "DESC" : "ASC"}`;
        });
      let sql =
        route === "orders"
          ? "SELECT t.*, COALESCE((SELECT json_agg(i) FROM order_items i WHERE i.order_id=t.id), '[]') AS order_items FROM orders t"
          : "SELECT t.* FROM menu_items t";
      // Drop the old-status predicate after the update when selecting its result.
      const selectWhere = method === "PATCH" ? " WHERE t.id = $1" : clause;
      sql +=
        selectWhere +
        (ordering.length ? ` ORDER BY ${ordering.join(",")}` : "");
      const limit = Number(url.searchParams.get("limit") || 1000);
      const offset = Number(url.searchParams.get("offset") || 0);
      sql += ` LIMIT ${limit} OFFSET ${offset}`;
      const result = await db.query(sql, method === "PATCH" ? [args[0]] : args);
      return Response.json(
        method === "PATCH" ||
          headers.get("accept")?.includes("vnd.pgrst.object")
          ? result.rows[0] || null
          : result.rows,
      );
    } catch (error) {
      return Response.json(
        { code: error.code || "TEST_ERROR", message: error.message },
        { status: 400 },
      );
    }
  };
});
after(async () => {
  global.fetch = nativeFetch;
  await db.close();
});

function request(route, body, kind = "webhook", method = "POST") {
  const headers = { "Content-Type": "application/json" };
  if (kind === "webhook")
    headers["x-elevenlabs-secret"] = process.env.ELEVENLABS_WEBHOOK_SECRET;
  if (kind === "staff")
    headers["x-admin-password"] = process.env.ADMIN_PASSWORD;
  return new Request(`http://localhost${route}`, {
    method,
    headers,
    ...(method !== "GET" ? { body: JSON.stringify(body) } : {}),
  });
}
function payload(key, changes = {}) {
  return {
    room_number: "502",
    confirmed: true,
    idempotency_key: key,
    items: [
      { menu_item_id: "chicken_burger", quantity: 2 },
      { menu_item_id: "coke", quantity: 1 },
    ],
    special_instructions: "No ice",
    ...changes,
  };
}

test("webhook and kitchen authentication fail closed and reject wrong credentials", () => {
  assert.equal(
    auth.verifyWebhookSecret(request("/api/orders", {}, "none")).status,
    401,
  );
  assert.equal(
    auth.verifyAdminAuth(request("/api/orders", {}, "none")).status,
    401,
  );
  assert.equal(
    auth.verifyWebhookSecret(request("/api/orders", {})).authorized,
    true,
  );
  const secret = process.env.ELEVENLABS_WEBHOOK_SECRET;
  delete process.env.ELEVENLABS_WEBHOOK_SECRET;
  assert.equal(
    auth.verifyWebhookSecret(request("/api/orders", {}, "none")).status,
    503,
  );
  process.env.ELEVENLABS_WEBHOOK_SECRET = secret;
  const password = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  assert.equal(
    auth.verifyAdminAuth(request("/api/orders", {}, "none")).status,
    503,
  );
  process.env.ADMIN_PASSWORD = password;
});
test("staff cookie is signed, expires, and rejects forgery and the old raw-password cookie", async () => {
  const response = await login.POST(
    request(
      "/api/admin/login",
      { password: process.env.ADMIN_PASSWORD },
      "none",
    ),
  );
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.ok(cookie.includes("HttpOnly"));
  assert.ok(cookie.includes("SameSite=strict"));
  assert.ok(!cookie.includes(process.env.ADMIN_PASSWORD));
  const session = cookie.split(";")[0];
  assert.equal(
    auth.verifyAdminAuth(
      new Request("http://localhost", { headers: { cookie: session } }),
    ).authorized,
    true,
  );
  assert.equal(
    auth.verifyAdminAuth(
      new Request("http://localhost", {
        headers: { cookie: `${session}tampered` },
      }),
    ).authorized,
    false,
  );
  assert.equal(
    auth.verifyAdminAuth(
      new Request("http://localhost", {
        headers: { cookie: `hv_admin_auth=${process.env.ADMIN_PASSWORD}` },
      }),
    ).authorized,
    false,
  );
  const originalNow = Date.now;
  Date.now = () => originalNow() + 13 * 3600 * 1000;
  assert.equal(
    auth.verifyAdminAuth(
      new Request("http://localhost", { headers: { cookie: session } }),
    ).authorized,
    false,
  );
  Date.now = originalNow;
  const logout = await login.DELETE(
    new Request("http://localhost/api/admin/login", { method: "DELETE" }),
  );
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
});
test("cross-origin login and status mutations are rejected", async () => {
  assert.equal(
    (
      await login.POST(
        new Request("http://localhost/api/admin/login", {
          method: "POST",
          headers: { origin: "https://untrusted.test" },
        }),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await status.PATCH(
        new Request("http://localhost/api/orders/id", {
          method: "PATCH",
          headers: { origin: "https://untrusted.test" },
        }),
        { params: Promise.resolve({ id: "id" }) },
      )
    ).status,
    403,
  );
});
test("GET never places orders and guests cannot read or change tickets", async () => {
  assert.equal(
    (
      await orders.GET(
        request("/api/orders?items=coke&room_number=101", null, "none", "GET"),
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await status.PATCH(
        request("/api/orders/id", { status: "preparing" }, "none", "PATCH"),
        { params: Promise.resolve({ id: "id" }) },
      )
    ).status,
    401,
  );
  assert.equal(calculate.GET, undefined);
  assert.equal(
    (
      await orders.POST(
        request("/api/orders", payload("not-authorized"), "none"),
      )
    ).status,
    401,
  );
});
test("database menu supports unavailable items and empty results", async () => {
  await db.exec("UPDATE menu_items SET available=false WHERE id='water'");
  const publicMenu = await (
    await menu.GET(new Request("http://localhost/api/menu"))
  ).json();
  assert.equal(publicMenu.items.length, 7);
  const fullMenu = await (
    await menu.GET(
      new Request("http://localhost/api/menu?include_unavailable=true"),
    )
  ).json();
  assert.equal(fullMenu.items.find((i) => i.id === "water").available, false);
});
test("authoritative calculation aggregates quantities, ignores supplied prices, and never submits", async () => {
  const response = await calculate.POST(
    request(
      "/api/orders/calculate",
      payload("calculation-only", {
        confirmed: false,
        total: 1,
        price_cents: 1,
      }),
    ),
  );
  assert.equal(response.status, 200);
  const quote = await response.json();
  assert.equal(quote.total_cents, 3300);
  assert.equal(quote.order_placed, false);
  assert.match(quote.next_action, /place_order/);
  assert.equal(quote.order_id, undefined);
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
    0,
  );
  const calculated = await lib.calculateOrderFromDatabase([
    { menu_item_id: "coke", quantity: 1 },
    { menu_item_id: "Coca Cola", quantity: 2 },
  ]);
  assert.equal(calculated.total_cents, 1500);
  assert.equal(calculated.items.length, 1);
});
test("confirmed orders sent to the calculation URL fail clearly without saving or reporting success", async () => {
  const before = (await db.query("SELECT count(*)::int AS n FROM orders"))
    .rows[0].n;
  const confirmed = payload("wrong-endpoint");
  for (const body of [
    confirmed,
    { parameters: confirmed },
    { body: confirmed },
    { data: confirmed },
    { ...confirmed, confirmed: "true" },
  ]) {
    const response = await calculate.POST(
      request("/api/orders/calculate", body),
    );
    assert.equal(response.status, 400);
    const result = await response.json();
    assert.equal(result.success, false);
    assert.equal(result.order_placed, false);
    assert.match(result.error, /POST \/api\/orders/);
  }
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
    before,
  );
});
test("invalid, fractional, oversized, unavailable, and nonexistent items are rejected", async () => {
  for (const quantity of [0, -1, 1.5, 51])
    await assert.rejects(
      lib.calculateOrderFromDatabase([{ menu_item_id: "coke", quantity }]),
      lib.ValidationError,
    );
  for (const id of ["water", "missing"])
    await assert.rejects(
      lib.calculateOrderFromDatabase([{ menu_item_id: id, quantity: 1 }]),
      lib.ValidationError,
    );
});
test("confirmation, room, items, and stable idempotency key must all be explicit", async () => {
  for (const changes of [
    { confirmed: undefined },
    { confirmed: "true" },
    { confirmed: false },
    { room_number: undefined },
    { room_number: "" },
    { room_number: "12345678901234567" },
    { items: undefined },
    { idempotency_key: undefined },
  ]) {
    const result = await orders.POST(
      request("/api/orders", payload("invalid-order", changes)),
    );
    assert.equal(result.status, 400, JSON.stringify(changes));
  }
  assert.equal(lib.validateRoomNumber("Room 502"), "502");
  assert.equal(lib.validateRoomNumber("one two three"), "123");
});
test("atomic submission, repeat and concurrent retry all produce one order with consistent item totals", async () => {
  const results = await Promise.all([
    orders.POST(request("/api/orders", payload("confirmed-order"))),
    orders.POST(request("/api/orders", payload("confirmed-order"))),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  const [a, b] = await Promise.all(results.map((r) => r.json()));
  assert.equal(a.order_id, b.order_id);
  assert.equal(a.total_cents, 3300);
  assert.equal(
    a.items.reduce((sum, item) => sum + item.line_total_cents, 0),
    a.total_cents,
  );
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
    1,
  );
  const feed = await orders.GET(
    request("/api/orders", undefined, "staff", "GET"),
  );
  assert.equal(feed.status, 200);
  const ticket = (await feed.json()).orders.find(
    (order) => order.id === a.order_id,
  );
  assert.ok(ticket, "The confirmed order must be returned to the kitchen");
  assert.equal(ticket.status, "pending");
  assert.equal(ticket.room_number, "502");
  assert.equal(ticket.total_cents, a.total_cents);
  assert.equal(ticket.items.length, 2);
  const conflict = await orders.POST(
    request("/api/orders", payload("confirmed-order", { room_number: "999" })),
  );
  assert.equal(conflict.status, 409);
});
test("replay returns the saved snapshot even after menu availability and price change", async () => {
  await db.exec(
    "UPDATE menu_items SET price_cents=900, available=false WHERE id='coke'",
  );
  const result = await lib.createConfirmedOrder(payload("confirmed-order"));
  assert.equal(result.total_cents, 3300);
  assert.equal(result.idempotent_replay, true);
  await db.exec(
    "UPDATE menu_items SET price_cents=500, available=true WHERE id='coke'",
  );
});
test("missing atomic RPC fails without non-atomic fallback writes", async () => {
  omitRpc = true;
  const response = await orders.POST(
    request("/api/orders", payload("missing-rpc")),
  );
  omitRpc = false;
  assert.equal(response.status, 503);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM orders WHERE idempotency_key='missing-rpc'",
      )
    ).rows[0].n,
    0,
  );
});
test("status lifecycle rejects skipped/backward steps and stale concurrent updates", async () => {
  const order = await lib.createConfirmedOrder(payload("status-order"));
  const patch = (target) =>
    status.PATCH(
      request(
        `/api/orders/${order.order_id}`,
        { status: target },
        "staff",
        "PATCH",
      ),
      { params: Promise.resolve({ id: order.order_id }) },
    );
  assert.equal((await patch("ready")).status, 400);
  assert.equal((await patch("preparing")).status, 200);
  simulateRace = true;
  assert.equal((await patch("ready")).status, 409);
  assert.equal((await patch("delivered")).status, 200);
  assert.equal((await patch("pending")).status, 400);
});
test("active orders remain visible beyond the latest 200 deliveries", async () => {
  await db.exec(
    "INSERT INTO orders(room_number,status,total_cents,idempotency_key) SELECT '600','delivered',500,'history-' || n FROM generate_series(1,205) n",
  );
  const results = await lib.listOrders();
  assert.equal(
    results.filter((order) => order.status === "delivered").length,
    200,
  );
  assert.ok(
    results.some((order) => order.idempotency_key === "confirmed-order"),
  );
});
test("database trigger and transaction rollback enforce lifecycle and avoid partial orders", async () => {
  const id = (
    await db.query(
      "SELECT id FROM orders WHERE idempotency_key='confirmed-order'",
    )
  ).rows[0].id;
  await assert.rejects(
    db.query("UPDATE orders SET status='delivered' WHERE id=$1", [id]),
    /Invalid order status transition/,
  );
  await assert.rejects(
    db.query("SELECT create_order_atomic($1,$2,$3,$4,$5::jsonb)", [
      "901",
      "",
      true,
      "rollback-order",
      JSON.stringify([
        { menu_item_id: "coke", quantity: 1 },
        { menu_item_id: "missing", quantity: 1 },
      ]),
    ]),
    /invalid or currently unavailable/,
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM orders WHERE idempotency_key='rollback-order'",
      )
    ).rows[0].n,
    0,
  );
});
test("RLS hides private orders and anonymous/authenticated roles cannot execute privileged RPC", async () => {
  await db.exec(
    "GRANT USAGE ON SCHEMA public TO anon, authenticated; GRANT SELECT ON orders, order_items TO anon, authenticated;",
  );
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`SET ROLE ${role}`);
    assert.equal((await db.query("SELECT * FROM orders")).rows.length, 0);
    assert.equal((await db.query("SELECT * FROM order_items")).rows.length, 0);
    await assert.rejects(
      db.query(
        "SELECT create_order_atomic('502','',true,'confirmed-order','[]'::jsonb)",
      ),
      /permission denied/,
    );
    await db.exec("RESET ROLE");
  }
});

test("invalid kitchen filters return a validation response", async () => {
  const response = await orders.GET(
    request("/api/orders?status=unknown", null, "staff", "GET"),
  );
  assert.equal(response.status, 400);
});

test("the upgrade migration preserves orders and custom menu values and can run twice", async () => {
  const beforeOrders = (await db.query("SELECT count(*)::int AS n FROM orders"))
    .rows[0].n;
  await db.exec(
    "UPDATE menu_items SET price_cents=750, available=false WHERE id='water'",
  );
  const migration = fs.readFileSync(
    "supabase/migrations/20261111_harden_order_rpc.sql",
    "utf8",
  );
  await db.exec(migration);
  await db.exec(migration);
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
    beforeOrders,
  );
  const item = (
    await db.query(
      "SELECT price_cents, available FROM menu_items WHERE id='water'",
    )
  ).rows[0];
  assert.equal(item.price_cents, 750);
  assert.equal(item.available, false);
});
