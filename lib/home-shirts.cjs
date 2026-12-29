// Add one explicitly selected size to the same cart used on the product page.
function addShirt(storage, origin, product, variant) {
  if (!variant || variant.availability !== 'in stock' || !product.variants.includes(variant)) {
    throw new Error('Unavailable size');
  }
  const cart = JSON.parse(storage.getItem('cart') || '[]');
  if (!Array.isArray(cart)) throw new Error('Invalid cart');
  const index = cart.findIndex(item => String(item.id) === String(product.id) && String(item.variant_id) === String(variant.id));
  const quantity = index < 0 ? 0 : Number(cart[index].quantity);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity >= 99) return false;
  const line = {
    id: product.id, variant_id: variant.id, variant_name: variant.size,
    name: product.name, price: variant.price, quantity: quantity + 1,
    image: new URL(product.images[0], origin).href,
  };
  if (index < 0) cart.push(line);
  else cart[index] = { ...cart[index], ...line };
  storage.setItem('cart', JSON.stringify(cart));
  return true;
}
module.exports = { addShirt };
