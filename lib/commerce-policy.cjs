const STORE_ID = "18032822";
const HIDDEN_PRODUCT_IDS = new Set();
const { PRODUCTS } = require('./product-merchandising.cjs');
const {productGate}=require('./product-tax.cjs');
// Existing owner-curated products only. New Printful syncs require explicit approval.
const APPROVED_PRODUCT_IDS = new Set([
  513733610,513735458,513716664,511060909,477565314,477543914,
  475474242,475474870,475475243,
  475453387,475454664,475457459,475461765,
  473981186,473991005,473985115,473987159,473987719,473990688,
  473808622,473834484,
  473689891,
  471744647,471744585,471950476,471744283,
  430964873,429821634,429728777,429536493,475168585,428983169,
  428982889,428980566,428851907,428851698,428851608,428851513,428821578,
]);
function getDisplayProductName(product) {
  return PRODUCTS[Number(product?.id)]?.name ||
    String(product?.name || "Local Jagoff Product").trim() || "Local Jagoff Product";
}
function productVisible(product) {
  return Number.isSafeInteger(Number(product?.id)) && Number(product.id) > 0 &&
    APPROVED_PRODUCT_IDS.has(Number(product.id)) &&
    !HIDDEN_PRODUCT_IDS.has(Number(product.id)) && product.is_ignored === false && productGate(product).allowed;
}

function variantUnavailableReason(product, variant) {
  if (!productVisible(product) || !variant || !Number.isSafeInteger(Number(variant.id)) ||
      Number(variant.id) < 1 || Number(variant.sync_product_id) !== Number(product.id) ||
      variant.synced !== true || variant.is_ignored !== false ||
      variant.availability_status !== "active") return "availability";
  if (!variantColorApproved(product, variant)) return "availability";
  if (!productGate(product,variant).allowed) return 'tax_classification';
  if (variant.currency !== "USD") return "currency";
  if (amountCents(variant.retail_price) === null) return "price";
  return null;
}

function variantColorApproved(product, variant) {
  if ([513733610,513735458,513716664].includes(Number(product?.id))) {
    // Printful supplies the numeric sync ID. Limit these shirts to their black adult sizes.
    return variant?.color === 'Black' && ['S','M','L','XL','2XL','3XL','4XL','5XL'].includes(variant.size);
  }
  if (Number(product?.id) === 511060909) {
    return variant?.color === 'Black' && ['S','M','L','XL','2XL','3XL','4XL','5XL'].includes(variant.size)
      && Number(variant.id) >= 5730065143 && Number(variant.id) <= 5730065150;
  }
  // The owner revoked Black for this design; fail closed for unapproved colors.
  return Number(product?.id) !== 473808622 || variant?.color === "White";
}

function amountCents(value) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(value))) return null;
  const [whole, fraction = ""] = String(value).split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 99999999 ? cents : null;
}

function detectCategory(name) {
  const words = String(name).toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ");
  if (words.includes("724")) return "724";
  if (words.some(w => /^(hoodies?|hooded)$/.test(w))) return "hoodies";
  if (words.some(w => /^(sweatshirts?|crewnecks?)$/.test(w))) return "sweatshirts";
  if (words.some(w => /^(pullovers?|fleece)$/.test(w))) return "hoodies";
  if (words.some(w => /^(hats?|caps?|trucker|beanies?)$/.test(w))) return "hats";
  if (words.some(w => /^(tees?|tshirts?|shirts?|tanks?)$/.test(w))) return "tees";
  return "other";
}

function variantLabel(product, variant) {
  const name = String(variant.name || "Default");
  if (name === product.name) return [variant.color, variant.size].filter(Boolean).join(' / ') || 'Default';
  return name.startsWith(product.name + " / ") ? name.slice(product.name.length + 3) : name;
}

module.exports = { STORE_ID, HIDDEN_PRODUCT_IDS, APPROVED_PRODUCT_IDS, getDisplayProductName,
  productVisible, variantUnavailableReason, variantColorApproved, amountCents, detectCategory, variantLabel };
