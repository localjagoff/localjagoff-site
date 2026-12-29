import Head from 'next/head';
import Link from 'next/link';
import Navbar from '../components/Navbar';
import YinzFeature from '../components/YinzFeature';
import useCatalog from '../lib/useCatalog';
import { money } from '../lib/storefront.cjs';
import { ArrowRight, ArrowUpRight } from 'lucide-react';

const picks = [
  { id: 513733610, name: 'Mike McCarthy Uses Hunt’s Ketchup T-Shirt', line: 'Yinz can debate the play call. The ketchup is settled.' },
  { id: 513735458, name: 'Mike McCarthy Is a Fat Bitch T-Shirt', line: 'The part of the postgame call they hit the dump button for.' },
];

function McCarthyTees({ catalog }) {
  return <section className="store-container yinz-pair" aria-label="Mike McCarthy shirts">
    {picks.map(({ id, name, line }) => {
      const item = catalog.products.find(p => Number(p.id) === id);
      const photo = <img src={'/images/products/' + id + '/feature.webp'} width="1080" height="1080" alt={'Front of the black ' + name}/>;
      return <article key={id}>
        {item ? <Link href={'/product/' + id}>{photo}</Link> : photo}
        <h2>{name}</h2>
        <p>{line}</p>
        {item ? <Link className="yinz-buy" href={'/product/' + id}>Shop the tee · From {money(item.retail_price)} <ArrowUpRight size={18}/></Link> :
          <div role="status">{catalog.loading ? 'Checking sizes…' : catalog.error ?
            <button className="yinz-buy" onClick={catalog.retry}>Retry sizes</button> : 'Currently unavailable'}</div>}
      </article>;
    })}
  </section>;
}

export default function Yinz() {
  const catalog = useCatalog();
  const title = 'Yinz Asked For It | Pittsburgh Sports Satire | Local Jagoff';
  const description = 'Pittsburgh sports satire, game-day memes and the Local Jagoff shirts that come out of the group chat.';
  return <div className="storefront">
    <Head>
      <title>{title}</title>
      <meta name="description" key="description" content={description}/>
      <meta property="og:title" key="og:title" content={title}/>
      <meta property="og:description" key="og:description" content={description}/>
    </Head>
    <Navbar/>
    <main id="main-content" className="yinz-page">
      <header className="store-container yinz-mast">
        <p className="yinz-kicker">Local Jagoff &nbsp; / &nbsp; Pittsburgh sports satire</p>
        <h1>Yinz Asked For It<span>.</span></h1>
        <p>Game-day memes, Monday morning takes and the ones yinz wanted on a shirt.</p>
      </header>
      <McCarthyTees catalog={catalog}/>
      <YinzFeature catalog={catalog} allar/>
      <YinzFeature catalog={catalog}/>
      <section className="store-container yinz-column" id="postgame">
        <p className="yinz-kicker">The group chat &nbsp; / &nbsp; Football</p>
        <h2>After further review<span>…</span></h2>
        <div className="yinz-jokes">
          <article>
            <h3>Game-day meme</h3>
            <p>Me at kickoff</p><strong>“I’m not lettin’ football ruin my Sunday.”</strong>
            <p>Me at 1:06</p><strong>“Who’s got the number for the front office?”</strong>
          </article>
          <article>
            <h3>Injury report</h3>
            <p>Dad’s recliner</p><strong>Questionable. Took a knee to the footrest.</strong>
            <p>The good remote</p><strong>Out. Last seen heading toward the ficus.</strong>
          </article>
        </div>
        <Link className="text-link" href="/tees">Browse all Pittsburgh tees <ArrowRight size={18}/></Link>
      </section>
    </main>
  </div>;
}
