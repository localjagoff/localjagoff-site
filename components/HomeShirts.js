import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, ChevronDown, ShoppingBag } from 'lucide-react';
import { money } from '../lib/storefront.cjs';
import { merchandising } from '../lib/product-merchandising.cjs';
import { getTracker } from '../lib/meta-pixel.cjs';
import { addShirt } from '../lib/home-shirts.cjs';

const shirts = [513733610, 513735458, 513716664, 511060909];

function Shirt({ id, catalog }) {
  const [selection, select] = useState('');
  const [notice, setNotice] = useState('');
  const product = catalog.products.find(p => Number(p.id) === id);
  const title = product?.name || merchandising(id).name;
  const options = product?.variants?.filter(v => v.availability === 'in stock') || [];
  const variant = options.find(v => String(v.id) === selection);
  const ready = options.length > 0;
  const href = '/product/' + id + (variant ? '?variant=' + variant.id : '');
  function add(event) {
    event.preventDefault();
    if (!variant) return;
    try {
      const result = addShirt(window.localStorage, window.location.origin, product, variant);
      if (!result) { setNotice('This size is already at the cart limit.'); return; }
    } catch {
      setNotice('Couldn’t save your cart. Check your browser storage settings.');
      return;
    }
    setNotice('');
    window.dispatchEvent(new Event('cartUpdated'));
    getTracker()?.addToCart([{ id, variant_id: variant.id, quantity: 1, unit_amount: variant.unit_amount }]);
  }
  return <article className="home-tee">
    <Link className="home-tee-link" href={href} aria-label={'View ' + title}>
      <img src={'/images/products/' + id + '/feature.webp'} alt={title} width="1080" height="1080" decoding="async" />
      <h3>{title.replace(/ T-Shirt$/, '')}</h3>
    </Link>
    {ready ? <>
      <p className="home-tee-price" aria-live="polite">{variant ? money(variant.price) : 'From ' + money(product.retail_price)}</p>
      <form onSubmit={add} aria-label={'Shop ' + title}>
        <label>
          <span className="sr-only">Size for {title}</span>
          <select required value={variant ? selection : ''} onChange={e => {select(e.target.value);setNotice('');}}>
            <option value="" disabled>Size</option>
            {options.map(v => <option key={v.id} value={v.id}>{v.size}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </label>
        <button type="submit" aria-label={'Add ' + title + ' to cart'}><ShoppingBag size={17} aria-hidden="true" /><span>Add<span className="home-tee-long"> to cart</span></span></button>
      </form>
      {notice && <p role="alert">{notice}</p>}
    </> : <div className="home-tee-status" role="status">{catalog.loading ? 'Checking sizes…' : catalog.error ?
      <button type="button" onClick={catalog.retry}>Retry sizes</button> : 'Currently unavailable'}</div>}
  </article>;
}

export default function HomeShirts({ catalog }) {
  return <section className="home-shirts" aria-labelledby="home-shirts-title" id="game-day-tees">
    <div className="store-container">
      <header>
        <h2 id="home-shirts-title">Yinz Asked For It.</h2>
        <Link href="/yinz-asked-for-it">View collection <ArrowUpRight size={18} aria-hidden="true" /></Link>
      </header>
      <div className="home-tee-grid">{shirts.map(id => <Shirt key={id} id={id} catalog={catalog}/>)}</div>
    </div>
  </section>;
}
