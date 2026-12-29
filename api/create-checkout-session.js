const Stripe = require("stripe");
const { STORE_ID } = require("../lib/commerce-policy.cjs");
const { CommerceError, resolveCart, encodeItems, siteOrigin, assertCheckoutEnvironment } = require("../lib/commerce.cjs");
const { couponCode } = require("../lib/meta-checkout.cjs");
const { receiptCookie, CLEAR_COOKIE } = require('../lib/checkout-receipt.cjs');
const { shippingQuote, SHIPPING_RATE_VERSION, CHECKOUT_DELIVERY } = require('../lib/shipping-policy.cjs');
const { WantedError: TaxPolicyError } = require('../lib/wanted-policy.cjs');
const {createHash}=require('node:crypto');
const measurementEventId=identity=>'lj_checkout_'+createHash('sha256').update('localjagoff-meta-checkout-v1:'+identity).digest('hex');

function createCheckoutHandler({env=process.env,stripeFactory=(key)=>new Stripe(key,
  {timeout:10000,maxNetworkRetries:0,httpClient:Stripe.createFetchHttpClient(),
    ...(env.STRIPE_NORMAL_CHECKOUT_ENABLED==='true'?{apiVersion:require('../lib/normal-hosted-checkout.cjs').API_VERSION}:{})}),fetchImpl,taxStore,resolveGeography,now=Date.now}={}) {
return async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (req.body && Object.hasOwn(req.body, "wanted_order_id")) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(410).json({ error: "Custom orders are no longer available." });
  }

  try {
    if (env.CHECKOUT_PAUSED === "true") throw new CommerceError("Checkout temporarily paused", 503);
    assertCheckoutEnvironment(env);
    const stripe = stripeFactory(env.STRIPE_SECRET_KEY);
    const normalMode=env.STRIPE_NORMAL_CHECKOUT_ENABLED==='true';
    if(normalMode&&require('../lib/deployment.cjs').isProduction(env)&&
      (env.COMMUNICATIONS_ENABLED!=='true'||env.PA_TAX_ENABLED!=='true'))
      throw new CommerceError('Normal checkout requires the existing paid-order and PA ledger workflow.',503);
    const coupon = couponCode(req.body?.coupon);
    const items = await resolveCart(req.body?.items, { apiKey: env.PRINTFUL_API_KEY,...(fetchImpl?{fetchImpl}:{}) });
    const metadataItems = encodeItems(items);
    const subtotalCents = items.reduce((sum, item) => sum + item.unit_amount * item.quantity, 0);
    const shippingAmount = shippingQuote(items, subtotalCents).amount;
    const siteUrl = siteOrigin(env);
    let promotionId;
    let discount=null;
    if (coupon) {
      const promotions = await stripe.promotionCodes.list({ code: coupon, active: true, limit: 2 });
      if (promotions.data.length !== 1 || !promotions.data[0].active ||
          promotions.data[0].coupon?.valid === false) {
        throw new CommerceError("Promo code is invalid or unavailable");
      }
      promotionId = promotions.data[0].id;
      const c=promotions.data[0].coupon;
      if(!normalMode&&env.PA_TAX_ENABLED==='true') {
        if(!c || c.valid!==true || c.applies_to || c.max_redemptions || promotions.data[0].max_redemptions ||
          promotions.data[0].restrictions?.minimum_amount || promotions.data[0].restrictions?.first_time_transaction || (c.amount_off && c.currency!=='usd'))
          throw new CommerceError('This promo requires owner review before tax quoting.',409);
        discount=c.amount_off?{type:'fixed',amount:Math.min(c.amount_off,subtotalCents),documented:true,description:coupon}:
          {type:'percent',basisPoints:Math.round(c.percent_off*100),documented:true,description:coupon};
      }
    }
    if(!normalMode&&env.PA_TAX_ENABLED==='true') {
      if(require('../lib/deployment.cjs').isProduction(env) &&
        env.COMMUNICATIONS_ENABLED!=='true')
        throw new CommerceError('Tax checkout requires the durable sales ledger and communications workflow.',503);
      if(!req.body?.address)return res.status(200).json({requires_address:true});
      const tax=require('../lib/storefront-tax.cjs');
      const store=taxStore||require('../lib/tax-store.cjs').createStore(env);
      if(req.body?.action==='quote') {
        const result=await tax.calculate(items,shippingAmount,discount,req.body.address,env,{store,resolveGeography,now});
        res.setHeader('Cache-Control','no-store');return res.status(200).json(result);
      }
      const {key,record}=await tax.accept({items,shipping:shippingAmount,discount,destination:req.body?.address,
        token:req.body?.quote_token,name:req.body?.name,email:req.body?.email,env,store,resolveGeography,now});
      const customer=await stripe.customers.create({name:record.name,email:record.email,address:record.address,
        shipping:{name:record.name,address:record.address}},{idempotencyKey:`tax-customer/${key}`});
      const session=await stripe.checkout.sessions.create({mode:'payment',payment_method_types:['card'],customer:customer.id,
        line_items:record.paymentLines,allow_promotion_codes:false,automatic_tax:{enabled:false},
        shipping_options:[{shipping_rate_data:{type:'fixed_amount',fixed_amount:{amount:shippingAmount,currency:'usd'},display_name:'Standard Shipping'}}],
        phone_number_collection:{enabled:true},metadata:{store_id:STORE_ID,items:metadataItems,commerce_version:'3',tax_quote_key:key,shipping_rate_version:SHIPPING_RATE_VERSION},
        success_url:`${siteUrl}/success`,cancel_url:`${siteUrl}/checkout`},{idempotencyKey:`tax-checkout/${key}`});
      res.setHeader('Cache-Control','no-store');
      const cookie=req.body?.measurement_consent===true?receiptCookie(session.id,env):null;
      res.setHeader('Set-Cookie',cookie||CLEAR_COOKIE);
      return res.status(200).json({url:session.url,total:record.quote.total,shipping_amount:shippingAmount,
        measurement_event_id:measurementEventId(key),
        measurement_items:items.map(({id,variant_id,quantity,unit_amount})=>({id,variant_id,quantity,unit_amount}))});
    }
    const normalMetadata=normalMode?require('../lib/normal-hosted-checkout.cjs').metadata(items):{};
    if(!normalMode&&items.some(i=>require('../lib/product-tax.cjs').gate(i.taxCategory).status!=='PA_EXEMPT'))
      throw new CommerceError('Taxable checkout requires a delivery-address quote.',503);

    const makeAbsoluteImageUrl = (image) => {
      if (!image || typeof image !== "string") return null;

      if (image.startsWith("http://") || image.startsWith("https://")) {
        return image;
      }

      if (image.startsWith("/")) {
        return `${siteUrl}${image}`;
      }

      return `${siteUrl}/${image}`;
    };

    const line_items = items.map((item) => {
      const imageUrl = makeAbsoluteImageUrl(item.image);
      const cleanName = item.name || "Local Jagoff Item";
      const cleanVariant = item.variant_name || "";
      const quantity = item.quantity || 1;

      return {
        price_data: {
          currency: "usd",
          product_data: {
            name: cleanName,
            description: cleanVariant
              ? `Size / Option: ${cleanVariant} • Quantity: ${quantity}`
              : `Quantity: ${quantity}`,
            images: imageUrl ? [imageUrl] : [],
          },
          unit_amount: item.unit_amount,
        },
        quantity,
      };
    });

    const session = await stripe.checkout.sessions.create({
      ...(normalMode?{ui_mode:'hosted_page',allowed_payment_method_types:['card']}:{payment_method_types:['card']}),
      line_items,
      mode: "payment",
      ...(normalMode?{automatic_tax:{enabled:false}}:{}),
      ...(promotionId ? { discounts: [{ promotion_code: promotionId }] } : { allow_promotion_codes: true }),

      shipping_address_collection: {
        allowed_countries: ["US"],
      },

      shipping_options: [
        {
          shipping_rate_data: {
            type: "fixed_amount",
            fixed_amount: {
              amount: shippingAmount,
              currency: "usd",
            },
            display_name: "Standard Shipping",
          },
        },
      ],
      custom_text: { shipping_address: { message: CHECKOUT_DELIVERY } },

      phone_number_collection: {
        enabled: true,
      },

      metadata: {
        store_id: STORE_ID,
        items: metadataItems,
        commerce_version: "2",
        shipping_rate_version: SHIPPING_RATE_VERSION,
        ...normalMetadata,
      },

      success_url: `${siteUrl}/success`,
      cancel_url: `${siteUrl}/cart`,
    });

    const cookie = req.body?.measurement_consent === true ? receiptCookie(session.id, env) : null;
    res.setHeader('Set-Cookie', cookie || CLEAR_COOKIE);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ url: session.url, shipping_amount: shippingAmount,
      measurement_event_id: measurementEventId(session.id),
      measurement_items: items.map(({ id, variant_id, quantity, unit_amount }) => ({ id, variant_id, quantity, unit_amount })) });
  } catch (err) {
    console.error("Checkout failed", { code: err instanceof CommerceError ? err.message : "stripe_request_failed" });
    return res.status(err instanceof CommerceError || err instanceof TaxPolicyError ? err.status : 503).json({
      error: (err instanceof CommerceError || err instanceof TaxPolicyError) && !/printful/i.test(err.message)
        ? err.message : "Checkout unavailable; please try again",
    });
  }
};
}
module.exports=createCheckoutHandler();
module.exports.createCheckoutHandler=createCheckoutHandler;
