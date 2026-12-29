import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { money } from '../lib/storefront.cjs';

export default function YinzFeature({ catalog, compact=false, allar=false }) {
  const id = allar ? 513716664 : 511060909;
  const title = allar ? 'Allar Power' : 'Fire Mike McCarthy';
  const item = catalog.products.find(p => Number(p.id) === id);
  const shirt = '/product/' + id;
  const section = '/yinz-asked-for-it';
  const action = item ? (compact ? 'Shop from ' : 'Shop the tee · From ') + money(item.retail_price) : null;
  return <section className={compact ? 'yinz-feature yinz-compact' : allar ? 'yinz-feature yinz-allar' : 'yinz-feature'} aria-label={title + ' T-Shirt'}>
    <div className="store-container yinz-row">
      <div className="yinz-copy">
        {compact ? <Link className="yinz-kicker" href={section}>Yinz Asked For It <ArrowUpRight size={16}/></Link> :
          <p className="yinz-kicker">Pittsburgh football &nbsp; / &nbsp; {allar ? 'No. 16' : 'The meltdown'}</p>}
        <h2>{title}{compact ? ' Tee' : ' T-Shirt'}</h2>
        <p>{allar ? 'First we had Cowher Power. Now we’ve got Allar Power. Yinz kept the old TV, right?' : compact ? 'The family group chat, edited for public wear.' : 'We gave an ice cream sandwich a headset. It’s already used two timeouts trying to get the wrapper off.'}</p>
        {action ? <Link href={shirt} className="yinz-buy">{action} <ArrowUpRight size={18}/></Link> :
          compact ? <Link className="yinz-buy" href={section}>See the story <ArrowUpRight size={18}/></Link> :
          <div role="status">{catalog.loading ? 'Checking sizes…' : catalog.error ?
            <button className="yinz-buy" onClick={catalog.retry}>Retry sizes</button> : 'Currently unavailable'}</div>}
      </div>
      <Link className="yinz-picture" href={item ? shirt : compact ? section : '#postgame'} aria-label={item ? 'View the ' + title + ' T-Shirt' : 'Read the postgame jokes'}>
        <img src={'/images/products/' + id + '/feature.webp'} alt={allar ? 'Black Allar Power tee with a gold varsity burst and number 16' : 'Black Fire Mike McCarthy tee with a melting ice cream sandwich wearing a headset'} width="1080" height="1080" fetchPriority={compact || allar ? "high" : "auto"}/>
      </Link>
    </div>
  </section>;
}
