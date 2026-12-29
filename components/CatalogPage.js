import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState } from 'react';
import { ArrowRight, SlidersHorizontal } from 'lucide-react';
import Navbar from './Navbar';
import ProductCard from './ProductCard';
import useCatalog from '../lib/useCatalog';
import { CATEGORIES, DEPARTMENTS, SMALL_GOODS, inCategory, inSmallCategory, sortCatalog } from '../lib/storefront.cjs';

import { isApparelCategory, AREA_COLLECTIONS, collectionForProduct, selectedCollection } from '../lib/apparel-collections.cjs';

export function CatalogStatus({ loading, error, retry }) {
  if (error) return <div className="catalog-status" role="alert"><h2>The shop is taking a moment.</h2><p>We couldn't load the collection. Please try again.</p><button className="store-button" onClick={retry}>Try again <ArrowRight size={18} /></button></div>;
  if (loading) return <div className="catalog-skeleton" role="status" aria-label="Loading collection">{[1, 2, 3].map(n => <div key={n} />)}<span className="sr-only">Loading collection</span></div>;
  return null;
}

export default function CatalogPage({ category }) {
  const catalog = useCatalog();
  const [sort, setSort] = useState('curated');
  const [sub, setSub] = useState('All');
  const current = CATEGORIES.find(item => item.key === category);
  const router = useRouter();
  const apparel = isApparelCategory(category);
  const collection = apparel ? selectedCollection(router.query.collection) : 'all';
  const selection = AREA_COLLECTIONS.find(item => item.key === collection);
  const categoryProducts = catalog.products.filter(product => inCategory(product, category));
  // An unfiltered department with a single design group needs no mobile picker.
  const oneGroup = collection === 'all' && new Set(categoryProducts.map(collectionForProduct)).size <= 1;
  const products = sortCatalog(categoryProducts.filter(product =>
    (category !== 'stuff' || inSmallCategory(product, sub)) &&
    (collection === 'all' || collectionForProduct(product) === collection)
  ), sort);
  return <div className="storefront category-store">
    <Head><title>{`${current.label} | Local Jagoff`}</title><meta name="description" content={`${current.description} Shop Local Jagoff.`} key="description" /><link rel="canonical" href={`https://www.localjagoff.com${current.href}`} key="canonical" /></Head>
    <Navbar />
    <main id="main-content">
      <header className="collection-heading store-container"><p className="store-eyebrow"><Link href="/">Local Jagoff</Link> / The collection</p><h1>{current.label}<span className="brand-period">.</span></h1><p>{current.description}</p></header>
      <nav className="category-tabs store-container" aria-label="Shop categories">{DEPARTMENTS.map(item => <Link key={item.key} href={item.href} aria-current={item.key === category ? 'page' : undefined}>{item.label}</Link>)}</nav>
      <section className="store-container collection-content" aria-label={current.label}>
        {apparel && <nav className="area-collections" data-single-group={oneGroup || undefined} aria-label={`Collections for ${current.label}`}>
          <div className="area-collection-grid">
            <Link className="area-all-mobile" shallow scroll={false} prefetch={false}
              href={current.href} aria-current={collection === 'all' ? 'page' : undefined}>All</Link>
            {AREA_COLLECTIONS.map(item => {
              const count = categoryProducts.filter(product => collectionForProduct(product) === item.key).length;
              return <Link key={item.key} className="area-collection-tile"
                data-empty={(!catalog.loading && !catalog.error && count === 0) || undefined}
                href={{ pathname: current.href, query: { collection: item.key } }}
                shallow scroll={false} prefetch={false}
                aria-current={collection === item.key ? 'page' : undefined}>
                <span className="area-collection-name">{item.label}</span>
                <span className="area-collection-description">{item.description}</span>
                {!catalog.loading && !catalog.error && <span className="area-collection-count">{count ? `${count} ${count === 1 ? 'style' : 'styles'}` : 'No styles yet'}</span>}
              </Link>;
            })}
          </div>
          <Link className="area-show-all text-link" shallow scroll={false} prefetch={false}
            href={current.href} aria-current={collection === 'all' ? 'page' : undefined}>View all {current.label.toLowerCase()}</Link>
        </nav>}
        {category === 'stuff' && <div className="small-goods-filters" aria-label="Small goods categories">{['All', ...SMALL_GOODS].map(item => <button key={item} type="button" aria-pressed={item === sub} onClick={() => setSub(item)}>{item}</button>)}</div>}
        <div className="collection-toolbar"><span aria-live="polite">{catalog.loading ? 'Loading collection' : `${products.length} ${products.length === 1 ? 'style' : 'styles'}`}</span><label><SlidersHorizontal size={16} /> <span className="sr-only">Sort products</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="curated">Featured order</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name: A to Z</option></select></label></div>
        <CatalogStatus {...catalog} />
        {!catalog.loading && !catalog.error && (products.length ? <div className="shop-grid">{products.map(product => <ProductCard key={product.id} product={product} />)}</div> : selection ? <div className="small-goods-empty">
          <span className="store-eyebrow">{selection.label}</span>
          <h2>No {current.label.toLowerCase()} in this collection yet.</h2>
          <p>Browse every style in this category, or explore the area-code collections in other apparel.</p>
          <Link href={current.href} shallow scroll={false} prefetch={false} className="store-button">View all {current.label.toLowerCase()} <ArrowRight size={18} /></Link>
        </div> : <div className="small-goods-empty"><span className="store-eyebrow">{sub === 'All' ? 'Not on the shelf. Yet.' : sub}</span><h2>Good things.<br />Small packages.</h2><p>{category === 'stuff' ? "Stickers, keychains and magnets aren't on the shelf yet. Good things take a minute." : 'No products are available in this collection right now.'}</p><Link className="store-button" href="/tees">Shop the T-Shirts <ArrowRight size={18} /></Link><Link className="text-link" href="/contact">Got something in mind? Get in touch <ArrowRight size={17} /></Link></div>)}
      </section>
      <div className="collection-service store-container"><span>Made to order.</span><Link href="/terms#shipping">Free US Standard shipping on orders $60+.</Link><Link href="/contact">Questions? Talk to us <ArrowRight size={16} /></Link></div>
    </main>
  </div>;
}
