import { getTracker, dispatchCheckout } from './meta-pixel.cjs';

export async function startCheckout(cart, coupon) {
  if (!Array.isArray(cart) || cart.length === 0) {
    alert("Your cart is empty");
    return;
  }

  try {
    const res = await fetch("/api/create-checkout-session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ items: cart, measurement_consent: getTracker()?.allowed() === true, ...(coupon ? { coupon } : {}) }),
    });

    const data = await res.json();
    if(data.requires_address) {
      sessionStorage.setItem('localjagoff-checkout-draft',JSON.stringify({items:cart,coupon:coupon||''}));
      window.location.href='/checkout/review';return;
    }

    if (data.url) {
      await dispatchCheckout(getTracker(), data, ms => new Promise(resolve => window.setTimeout(resolve, ms)));
      window.location.href = data.url;
      return;
    }

    alert(data.error || "Checkout failed");
  } catch (err) {
    console.error("Checkout error:", err);
    alert("Checkout failed");
  }
}
