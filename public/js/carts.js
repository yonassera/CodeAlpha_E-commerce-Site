const cartItemContainer = document.querySelector(".cart-items");
const subTotal = document.querySelector(".subtotal-price");
const checkout = document.querySelector(".checkout-btn");
const modal = document.querySelector(".modal");

let isUpdatingCart = false;

async function estimatedTotal() {
  const response = await fetch("/api/get-cart-subtotal", {
    method: "GET",
  });
  const result = await response.json();
  if (result.success && result.total > 0) {
    subTotal.textContent = "$" + Number(result.total).toFixed(2).replace(/\.00$/, "");
    checkout.classList.remove("disabled");
    checkout.disabled = false;
    return result.total;
  } else {
    subTotal.textContent = "$0";
    checkout.classList.add("disabled");
    checkout.disabled = true;
    return 0;
  }
}

modal.addEventListener("click", (e) => {
  const target = e.target.classList;
  if (target.contains("close-btn") || target.contains("modal")) {
    modal.style.display = "none";
  }
});

checkout.addEventListener("click", async () => {
  const resp = await fetch("/get-user-info", { method: "GET" });
  const res = await resp.json();

  if (!res.success) {
    window.location.href = "/login";
    return;
  }

  const subtotal = await estimatedTotal();
  if (!subtotal || subtotal <= 0) return;

  const response = await fetch(`/api/checkout/${subtotal}`, { method: "POST" });
  const result = await response.json();

  if (result.success) {
    modal.style.display = "flex";
    await fetchCartItems();
  }
});

cartItemContainer.addEventListener("click", async (e) => {
  const minusBtn = e.target.closest(".minus-btn");
  const plusBtn = e.target.closest(".plus-btn");
  const delBtn = e.target.closest(".del-item");
  const item = e.target.closest(".cart-item-container");

  if (minusBtn) {
    if (isUpdatingCart) return;
    const itemId = minusBtn.dataset.id;
    const quantityEl = document.getElementById(`cart${itemId}`);
    let q = Number(quantityEl.textContent);
    if (q <= 1) return;

    isUpdatingCart = true;
    minusBtn.disabled = true;
    q -= 1;
    quantityEl.textContent = q;
    try {
      const response = await fetch(`/api/adjust-cart-quantity/${itemId}/${q}`, {
        method: "PUT",
      });
      const result = await response.json();
      if (result.success) {
        await fetchCartItems();
      }
    } finally {
      isUpdatingCart = false;
    }
  } else if (plusBtn) {
    if (isUpdatingCart) return;
    const itemId = plusBtn.dataset.id;
    const maxStock = Number(plusBtn.dataset.stock);
    const quantityEl = document.getElementById(`cart${itemId}`);
    let q = Number(quantityEl.textContent);
    if (maxStock && q >= maxStock) return;

    isUpdatingCart = true;
    plusBtn.disabled = true;
    q += 1;
    quantityEl.textContent = q;
    try {
      const response = await fetch(`/api/adjust-cart-quantity/${itemId}/${q}`, {
        method: "PUT",
      });
      const result = await response.json();
      if (result.success) {
        await fetchCartItems();
      }
    } finally {
      isUpdatingCart = false;
    }
  } else if (delBtn) {
    if (isUpdatingCart) return;
    const itemId = delBtn.dataset.id;
    isUpdatingCart = true;
    try {
      const response = await fetch(`/api/delete-cart-element/${itemId}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (result.success) {
        await fetchCartItems();
      }
    } finally {
      isUpdatingCart = false;
    }
  } else if (
    item &&
    !e.target.closest(".del-item, .plus-btn, .minus-btn")
  ) {
    const itemId = item.dataset.id;
    window.location.href = `/product?id=${itemId}`;
  }
});

async function fetchCartItems() {
  const response = await fetch("/api/get-cart-items", { method: "GET" });
  const result = await response.json();

  if (result.success) {
    const cartItems = result.items
      .map(
        (item) => `
        <div class="cart-item-container" data-id="${item.id}">
            <div class="left-cart-info">
                <svg class="clickable del-item" data-id="${item.id}" xmlns="http://www.w3.org/2000/svg" height="30px" viewBox="0 -960 960 960" width="30px" fill="red"><path d="m376-300 104-104 104 104 56-56-104-104 104-104-56-56-104 104-104-104-56 56 104 104-104 104 56 56Zm-96 180q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520Zm-400 0v520-520Z"/></svg>
                <img class="item-img" src="${item.img}" alt="${item.title}">
                <div class="cart-item-info">
                    <h2 class="text">${item.title}</h2>
                    <p class="text">${item.category}</p>
                    <p class="text price">$${item.price}</p>
                </div>
            </div>
            <div class="right-cart-info">
                <button class="clickable minus-btn" data-id="${item.id}" ${item.quantity <= 1 ? "disabled" : ""} style="padding: 5px; border-radius: 10px; border: none; margin: 10px;">-</button>
                <p class="text quantity" id="cart${item.id}">${item.quantity}</p>
                <button class="clickable plus-btn" data-id="${item.id}" data-stock="${item.stock}" ${item.quantity >= item.stock ? "disabled" : ""} style="padding: 5px; border-radius: 10px; border: none; margin: 10px;">+</button>
            </div>
        </div>
    `,
      )
      .join("");
    cartItemContainer.innerHTML = cartItems;
  }
  await estimatedTotal();
}

fetchCartItems();
