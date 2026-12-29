import HomeShirts from '../components/HomeShirts';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Crown, Gamepad2 } from 'lucide-react';
import Navbar from '../components/Navbar';
import ProductCard from '../components/ProductCard';
import MatchingFit from '../components/MatchingFit';
import { CatalogStatus } from '../components/CatalogPage';
import useCatalog from '../lib/useCatalog';
import { getFeaturedProducts } from '../lib/featuredProducts';
import { CATEGORIES, DEPARTMENTS } from '../lib/storefront.cjs';

const CROWN_HOODIE_IMAGE = '/images/products/475474242/front.jpg';
const categoryImages = [
  '/images/products/473689891/front.jpg',
  '/images/products/Local-Jagoff-Keyverse-hoodie2.jpg',
  '/images/products/localjagoffhat003.jpg',
];
const departmentPhotos = {
  tees: categoryImages[0],
  hoodies: '/images/products/473987719/front.jpg',
  sweatshirts: '/images/products/475475243/front.jpg',
  hats: '/images/matching-fit/crown-knit.png',
};

function MobileShop() {
  return <>
    <section className="mobile-crown">
      <Link href="/product/475474242" className="mobile-crown-link">
        <div>
          <p><Crown size={17} aria-hidden="true" /> Pittsburgh, PA</p>
          <h1>Crown<br />Hoodie<span>.</span></h1>
          <span className="mobile-crown-action">Shop now <ArrowUpRight size={18} aria-hidden="true" /></span>
        </div>
        <img src={CROWN_HOODIE_IMAGE} alt="" width="2000" height="2000" fetchPriority="high" />
      </Link>
    </section>
    <nav className="departments store-container" aria-labelledby="shop-heading">
      <h2 id="shop-heading">Shop by category</h2>
      <div className="department-grid">
        {DEPARTMENTS.map(item => <Link key={item.key} href={item.href} className={`department department-${item.key}`}>
          <img src={departmentPhotos[item.key]} alt="" width="600" height="600" loading="lazy" decoding="async" />
          <span>{item.label}<ArrowUpRight size={21} aria-hidden="true" /></span>
        </Link>)}
      </div>
    </nav>
  </>;
}

export default function Home() {
  const catalog = useCatalog();
  const featured = getFeaturedProducts(catalog.products);
  return <div className="storefront">
    <Head>
      <title>Local Jagoff | Independent Pittsburgh Apparel</title>
      <meta name="description" content="Pittsburgh roots. Comedy comes first. Discover Local Jagoff graphic T-shirts, hoodies, sweatshirts and hats." key="description" />
      <link rel="canonical" href="https://www.localjagoff.com" key="canonical" />
      <link rel="preload" as="image" href={CROWN_HOODIE_IMAGE} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{__html: JSON.stringify({'@context':'https://schema.org','@type':'WebSite',name:'Local Jagoff',url:'https://www.localjagoff.com',publisher:{'@type':'Organization',name:'Local Jagoff',url:'https://www.localjagoff.com',email:'hello@localjagoff.com',contactPoint:{'@type':'ContactPoint',contactType:'customer support',email:'hello@localjagoff.com',url:'https://www.localjagoff.com/contact'}}})}} />
    </Head>
    <Navbar />
    <main id="main-content">
      <HomeShirts catalog={catalog} />
      <MobileShop />
      <section className="brand-hero crown-hero">
        <div className="store-container crown-hero-layout">
          <div className="brand-hero-copy"><p className="store-eyebrow">Independent apparel / Pittsburgh, PA</p><h1>LOCAL<br />JAGOFF<span>.</span></h1><p className="hero-description">Pittsburgh roots.<br />Original gear.</p><Link className="store-button" href="/product/475474242">Shop the Crown Hoodie <ArrowUpRight size={19} /></Link><Link className="text-link crown-hero-secondary" href="/tees">Browse tees <ArrowRight size={18} /></Link></div>
          <Link className="crown-hero-product" href="/product/475474242">
            <img src={CROWN_HOODIE_IMAGE} alt="Black Local Jagoff Crown Original Hoodie with a gold crown above the logo" width="2000" height="2000" fetchPriority="high" />
            <span>In focus / Crown Original Hoodie <ArrowUpRight size={18} aria-hidden="true" /></span>
          </Link>
        </div>
      </section>
      <div className="brand-strip"><span>Pittsburgh roots.</span><span>Independent attitude.</span><span>Made to order.</span></div>
      <MatchingFit {...catalog} />
      <section className="store-section store-container" id="current-drop">
        <div className="store-section-heading"><div><p className="store-eyebrow">Four new tees</p><h2>The new drop.</h2></div><Link className="text-link" href="/tees">Explore the collection <ArrowRight size={18} /></Link></div>
        <CatalogStatus {...catalog} />
        {!catalog.loading && !catalog.error && <div className="featured-products">{featured.map(product => <ProductCard key={product.id} product={product} />)}</div>}
      </section>
      <section className="category-band"><div className="store-container"><div className="store-section-heading"><div><p className="store-eyebrow">Find your uniform</p><h2>Everyday, your way.</h2></div><span className="section-aside">No occasion required.</span></div><div className="category-grid">{CATEGORIES.slice(0, 3).map((category, index) => <Link className="category-tile" key={category.key} href={category.href}><div><img src={categoryImages[index]} alt={category.label === 'T-Shirts' ? 'Black Pittsburgh Original Script Tee' : category.label === 'Hoodies' ? 'Black Local Jagoff zip hoodie' : 'Local Jagoff embroidered trucker hat'} width="600" height="600" loading="lazy" decoding="async" /></div><h3>{category.label}<ArrowUpRight size={23} /></h3></Link>)}</div></div></section>
      <section className="brand-story"><div className="store-container story-grid"><p className="store-eyebrow">A term of endearment.<br />Mostly.</p><div><h2>EVERY NEIGHBORHOOD<br /><span>HAS A JAGOFF.</span></h2><p>Original shirts, hoodies, and hats from Local Jagoff.</p><Link className="text-link" href="/whats-a-jagoff">So, what's a jagoff? <ArrowUpRight size={19} /></Link></div></div></section>
      <section className="off-clock"><div className="store-container off-clock-grid"><div><Gamepad2 size={30} strokeWidth={1.5} /><p className="store-eyebrow">Off the clock</p><h2>A little local nonsense.</h2><p>Put your reflexes where your mouth is.</p><div className="arcade-links"><Link href="/jagoff-jump">Jagoff Jump <ArrowUpRight size={17} /></Link><Link href="/yinzer-invaders">Yinzer Invaders <ArrowUpRight size={17} /></Link></div><Link className="text-link" href="/arcade">Enter the arcade <ArrowRight size={18} /></Link></div><div><p className="store-eyebrow">Keep it local</p><h2>Got something to say?</h2><p>A product question, an idea for the next drop, or a little constructive jagoffery. There's a real person on the other end.</p><Link className="text-link" href="/contact">Get in touch <ArrowRight size={18} /></Link><a className="text-link" href="https://www.facebook.com/profile.php?id=61588908282648" target="_blank" rel="noreferrer">Find Local Jagoff on Facebook <ArrowUpRight size={18} /></a></div></div></section>
    </main>
  </div>;
}
