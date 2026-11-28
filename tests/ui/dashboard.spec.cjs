const { test, expect } = require("@playwright/test");
const menuItems = [
  {
    id: "chicken_burger",
    name: "Chicken Burger",
    category: "Mains",
    price_cents: 1400,
    available: true,
    description: "Crispy chicken, herb aioli, aged cheddar, and a brioche bun.",
  },
  {
    id: "beef_burger",
    name: "Beef Burger",
    category: "Mains",
    price_cents: 1800,
    available: true,
    description:
      "Beef patty, caramelized shallots, smoked cheese, and signature sauce.",
  },
  {
    id: "caesar_salad",
    name: "Caesar Salad",
    category: "Sides & Salads",
    price_cents: 1200,
    available: true,
    description:
      "Baby romaine, Parmesan, garlic croutons, and classic dressing.",
  },
  {
    id: "water",
    name: "Water",
    category: "Beverages",
    price_cents: 300,
    available: false,
    description: "Still mineral water, 500ml.",
  },
];
function makeOrder(number, status, room, minutes) {
  return {
    id: `a000000${number}-1111-4222-8333-123456789012`,
    room_number: room,
    status,
    created_at: new Date(Date.now() - minutes * 60000).toISOString(),
    updated_at: new Date().toISOString(),
    special_instructions:
      number === 1
        ? "No onions in the burger. Please leave cutlery on the tray."
        : "",
    total_cents: 3300,
    total: 33,
    currency: "SGD",
    items: [
      {
        id: `${number}-1`,
        item_name: "Chicken Burger",
        menu_item_id: "chicken_burger",
        quantity: 2,
        line_total_cents: 2800,
      },
      {
        id: `${number}-2`,
        item_name: "Coke",
        menu_item_id: "coke",
        quantity: 1,
        line_total_cents: 500,
      },
    ],
  };
}
async function kitchenFixture(
  page,
  { signedIn = true, failInitial = false } = {},
) {
  let authed = signedIn;
  let failFetch = failInitial;
  let failPatch = false;
  const tickets = [
    makeOrder(1, "pending", "502", 12),
    makeOrder(2, "preparing", "808", 9),
    makeOrder(3, "ready", "1204", 5),
    makeOrder(4, "delivered", "309", 2),
  ];
  await page.route("**/api/admin/login", async (route) => {
    const method = route.request().method();
    if (method === "POST") {
      authed = route.request().postDataJSON().password === "test-password";
    }
    if (method === "DELETE") authed = false;
    await route.fulfill({
      status: authed || method === "DELETE" ? 200 : 401,
      json: { success: authed || method === "DELETE" },
    });
  });
  await page.route("**/api/orders", async (route) =>
    route.fulfill({
      status: failFetch ? 503 : 200,
      json: failFetch ? { success: false } : { success: true, orders: tickets },
    }),
  );
  await page.route("**/api/orders/*", async (route) => {
    const order = tickets.find((ticket) =>
      route.request().url().endsWith(ticket.id),
    );
    if (failPatch)
      return route.fulfill({ status: 500, json: { success: false } });
    order.status = route.request().postDataJSON().status;
    await route.fulfill({ json: { success: true, order } });
  });
  return {
    tickets,
    setFailFetch: (value) => {
      failFetch = value;
    },
    setFailPatch: (value) => {
      failPatch = value;
    },
  };
}
async function noOverflow(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("guest menu filters, availability, error recovery and mobile layout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route("**/api/menu?*", (route) =>
    route.fulfill({ json: { success: true, items: menuItems } }),
  );
  // Deterministically test a genuine load failure; never synthesize a call.
  await page.route("**/convai-widget-embed*", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Call Room Service" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Chicken Burger" }),
  ).toBeVisible();
  await expect(page.getByText("Voice ordering is unavailable")).toBeVisible();
  await page.screenshot({
    path: "test-results/guest-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Beverages", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Water", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Chicken Burger" }),
  ).toHaveCount(0);
  await expect(page.getByText("Unavailable", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await page.screenshot({
    path: "test-results/guest-mobile.png",
    fullPage: true,
  });
});

test("staff sign-in errors, success, logout and responsive layouts", async ({
  page,
}) => {
  await kitchenFixture(page, { signedIn: false });
  await page.goto("/kitchen");
  await page.getByLabel("Staff password").fill("wrong");
  await page.getByRole("button", { name: "Sign in to kitchen" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "isn’t correct",
  );
  await page.getByLabel("Staff password").fill("test-password");
  await page.getByRole("button", { name: "Sign in to kitchen" }).click();
  await expect(
    page.getByRole("heading", { name: "Kitchen overview" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Sign out", exact: true })
    .filter({ visible: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Welcome to the kitchen." }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/sign-in-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
});

test("kitchen search, sort, filters, valid lifecycle and status confirmation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await kitchenFixture(page);
  await page.goto("/kitchen");
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByRole("article").first()).toContainText("502");
  await page.screenshot({
    path: "test-results/kitchen-desktop.png",
    fullPage: true,
  });
  await page.getByLabel("Sort orders").selectOption("newest");
  await expect(page.getByRole("article").first()).toContainText("1204");
  await page.getByLabel("Search room, order ID, or dish").fill("a0000001");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Start preparing for room 502" })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Room 502 marked preparing",
  );
  await page
    .getByRole("button", { name: "Mark as ready for room 502" })
    .click();
  await page
    .getByRole("button", { name: "Mark as delivered for room 502" })
    .click();
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByLabel("Search room, order ID, or dish").fill("");
  await page
    .getByRole("group", { name: "Filter by order status" })
    .getByRole("button", { name: /Delivered/ })
    .click();
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.setViewportSize({ width: 820, height: 1180 });
  await noOverflow(page);
  await page.screenshot({
    path: "test-results/kitchen-tablet.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await page.screenshot({
    path: "test-results/kitchen-mobile.png",
    fullPage: true,
  });
});

test("background failures retain orders, clear upon retry, and status errors survive polling", async ({
  page,
}) => {
  const fixture = await kitchenFixture(page);
  await page.goto("/kitchen");
  await expect(page.getByRole("article")).toHaveCount(3);
  fixture.setFailFetch(true);
  await expect(page.getByText("Refresh interrupted")).toBeVisible({
    timeout: 7000,
  });
  await expect(page.getByRole("article")).toHaveCount(3);
  fixture.setFailFetch(false);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByText("Refresh interrupted")).toHaveCount(0);
  fixture.setFailPatch(true);
  await page
    .getByRole("button", { name: "Start preparing for room 502" })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Couldn’t update room 502",
  );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Couldn’t update room 502",
  );
  fixture.setFailPatch(false);
  await page.getByRole("button", { name: "Retry update" }).click();
  await expect(
    page.getByRole("button", { name: "Mark as ready for room 502" }),
  ).toBeVisible();
});

test("loading skeleton, initial error retry, and empty search", async ({
  page,
}) => {
  const fixture = await kitchenFixture(page, { failInitial: true });
  await page.goto("/kitchen");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "couldn't refresh",
  );
  await expect(page.getByText("The kitchen is all caught up")).toHaveCount(0);
  fixture.setFailFetch(false);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("article")).toHaveCount(3);
  await page
    .getByLabel("Search room, order ID, or dish")
    .fill("nothing-matches");
  await expect(
    page.getByRole("heading", { name: "No matching orders" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);
});

test("skeletons represent pending requests and the board recovers after loading", async ({
  page,
}) => {
  await kitchenFixture(page);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/api/orders", async (route) => {
    await gate;
    await route.fulfill({ json: { success: true, orders: [] } });
  });
  await page.goto("/kitchen");
  await expect(
    page.getByRole("status", { name: "Loading orders" }),
  ).toBeVisible();
  await expect(page.getByText("The kitchen is all caught up")).toHaveCount(0);
  release();
  await expect(
    page.getByRole("heading", { name: "The kitchen is all caught up" }),
  ).toBeVisible();
});

test("guest and kitchen pass automated WCAG accessibility checks", async ({
  page,
}) => {
  const AxeBuilder = require("@axe-core/playwright").default;
  await page.route("**/api/menu?*", (route) =>
    route.fulfill({ json: { success: true, items: menuItems } }),
  );
  await page.route("**/convai-widget-embed*", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Chicken Burger" }),
  ).toBeVisible();
  const guest = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(guest.violations).toEqual([]);
  await kitchenFixture(page);
  await page.goto("/kitchen");
  await expect(page.getByRole("article")).toHaveCount(3);
  const kitchen = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(kitchen.violations).toEqual([]);
});
