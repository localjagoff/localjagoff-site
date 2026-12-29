// Owner-approved designs; garment identities verified in Printful store 18032822.
// Public copy is shared by cards, product pages, checkout titles and catalog feeds.
const GARMENTS = {
  '5000': {
    model: 'Gildan 5000',
    card: 'Black classic-fit cotton tee',
    headline: 'Made for overtime on the couch.',
    copy: 'A black, classic-fit Gildan 5000 with a full front print and a plain back. Independent Pittsburgh fan satire from Local Jagoff.',
    details: ['100% cotton in Black', 'Unisex classic fit', 'Short sleeves and a crew neck'],
  },
  '562MR': {
    model: 'Jerzees 562MR',
    card: 'Classic crewneck sweatshirt',
    headline: 'An everyday layer. Original attitude.',
    copy: 'A black crewneck sweatshirt with the Local Jagoff identity front and center. An easy layer for cooler Pittsburgh days.',
    details: ['Jerzees 562MR crewneck', 'Black with a front print', 'Made to order'],
  },
  '82-480': {
    model: 'Otto Cap 82-480',
    card: 'Cotton-blend embroidered knit beanie',
    headline: 'Clean embroidery. Everyday warmth.',
    copy: 'A breathable cotton-acrylic knit with a form-fitting shape and fold-over cuff. Embroidered on the front in Local Jagoff colors.',
    details: ['60% cotton / 40% acrylic', 'Form-fitting knit; fold-over cuff', 'One size fits most'],
  },
  SP15: {
    model: 'Sportsman SP15',
    card: 'Embroidered pom-pom knit beanie',
    headline: 'Cold-weather knit. Local attitude.',
    copy: 'A 12-inch acrylic knit with a fold-over 3-inch cuff and a matching pom-pom. Front embroidery keeps the Local Jagoff identity clear.',
    details: ['100% acrylic', '12-inch knit; 3-inch fold-over cuff; pom-pom', 'One size fits most'],
  },
  MC1082: {
    model: 'Cotton Heritage MC1082',
    card: 'Premium soft-washed cotton tee',
    headline: 'Premium cotton. Better feel.',
    copy: 'Soft-washed combed ring-spun cotton gives this 5.5 oz midweight tee a smooth feel with everyday substance. Side seams and a standard fit keep the shape clean without an oversized cut.',
    details: ['100% combed ring-spun cotton', '5.5 oz fabric; tightly knit, 24 singles', 'Soft-washed finish; side-seamed construction; standard fit'],
  },
  M2580: {
    model: 'Cotton Heritage M2580',
    card: 'Premium cotton-face fleece hoodie',
    headline: 'Substantial fleece. Soft inside.',
    copy: 'An 8.5 oz cotton-blend fleece with a smooth cotton face and soft interior gives this pullover warmth and substance. The tailored shape, three-panel hood and flat drawstrings keep the finish clean.',
    details: ['65% ring-spun cotton / 35% polyester in Black; 100% cotton face', '8.5 oz fleece; modern, more tailored fit', 'Three-panel hood, flat drawstrings and front pouch pocket'],
  },
  '18600': {
    model: 'Gildan 18600 Heavy Blend',
    card: 'Soft 8 oz fleece zip hoodie',
    headline: 'Everyday fleece. Easy to layer.',
    copy: 'Soft fleece inside and out makes this 8 oz cotton-blend zip hoodie an easy everyday layer. A regular fit leaves room to move, with a metal zipper and front pockets for a practical finish.',
    details: ['50% cotton / 50% polyester', '8 oz fleece; regular fit', 'Full metal zipper, front pockets and drawcord hood'],
  },
};
const PRODUCTS = {
  513733610: { name: 'Mike McCarthy Uses Hunt’s Ketchup T-Shirt', category: 'tees', garment: '5000',
    design: 'In Pittsburgh, you can argue about fourth down all day. Put the wrong bottle next to the fries and the whole table agrees. “Mike McCarthy Uses Hunt’s Ketchup” pairs gold varsity lettering with a red script that drips right off the underline.' },
  513735458: { name: 'Mike McCarthy Is a Fat Bitch T-Shirt', category: 'tees', garment: '5000',
    design: 'Somebody asked how the game went. This was the entire reply. “Mike McCarthy Is a Fat Bitch” stacks gold and cream varsity letters down the front, with the last two words big enough to read from the next tailgate.' },
  513716664: { name: 'Allar Power T-Shirt', category: 'tees', garment: '5000',
    design: 'First we had Cowher Power. Now we’ve got Allar Power. A throwback to the days when the TV weighed more than the guy playing quarterback. Distressed gold varsity letters, a cream outline and No. 16 on the front.' },
  511060909: { name: 'Fire Mike McCarthy T-Shirt', category: 'tees', garment: '5000',
    design: 'It’s third and a yard. Your dad’s standing six inches from the TV explaining the play to a man who can’t hear him. Your mother’s yelling “SIT DAHN” from the kitchen. And the ice cream sandwich in the headset is melting faster than the lead. We put the family group chat on a shirt. Well, the part we could print.' },
  477565314: { name: '724 Arch Tee', category: 'tees', garment: 'MC1082', design: 'Gold Local Jagoff and Pittsburgh lettering arches around a bold 724 on the front of a black tee. Western PA attitude in black and gold.' },
  477543914: { name: '724 Crest Tee', category: 'tees', garment: 'MC1082', design: 'A round gold Local Jagoff crest frames a bold 724 on the front of a black tee. A clean Western PA statement in black and gold.' },
  475474242: { name: 'Local Jagoff Crown Original Hoodie', category: 'hoodies', garment: 'M2580', design: 'A gold crown tops the bold Local Jagoff wordmark, outlined in white, with A Pittsburgh Original in vintage block lettering beneath it. A front print on a black pullover hoodie.' },
  475474870: { name: 'Local Jagoff Crown Original Tee', category: 'tees', garment: 'MC1082', design: 'The crowned gold Local Jagoff wordmark pairs with A Pittsburgh Original in vintage block lettering. A clean white outline and a black tee keep the front graphic bold and unmistakably local.' },
  475475243: { name: 'Local Jagoff Crown Original Sweatshirt', category: 'sweatshirts', garment: '562MR', design: 'The gold crowned Local Jagoff wordmark and A Pittsburgh Original vintage block lettering on the front of a black crewneck. Black, white and gold for cold-weather days.' },
  475453387: { name: 'Local Jagoff Black & Gold Knit Beanie', category: 'hats', garment: '82-480', design: 'Stacked gold Local Jagoff lettering embroidered on the cuff of a black knit beanie. A straightforward black-and-gold finish for everyday wear.' },
  475454664: { name: 'Local Jagoff Black & Gold Pom-Pom Beanie', category: 'hats', garment: 'SP15', design: 'Stacked gold Local Jagoff lettering embroidered on a black cuff, finished with a black pom-pom. Pittsburgh colors for cold-weather days.' },
  475457459: { name: 'Local Jagoff Crown Knit Beanie', category: 'hats', garment: '82-480', design: 'A gold crown tops the bold Local Jagoff wordmark, with black definition and a white outline embroidered on the cuff of a black knit beanie.' },
  475461765: { name: 'Local Jagoff Crown Pom-Pom Beanie', category: 'hats', garment: 'SP15', design: 'The crowned Local Jagoff wordmark in gold, black and white embroidery on a black cuff, topped with a matching black pom-pom.' },
  475168585: { name: 'Pittsburgh 412 Rocker Zip Hoodie', category: 'hoodies', garment: '18600', design: 'Matching gold Local Jagoff and Pittsburgh rockers frame a bold 412 on the back of this black zip hoodie. Compact Pittsburgh Original tabs sit on the left chest. Black, white and gold, front to back.' },
  473981186: { name: 'Crowned 724 Hoodie', category: 'hoodies', garment: 'M2580', design: 'The crowned Local Jagoff 724 keystone on a black pullover. Western PA identity, in black, white and gold.' },
  473991005: { name: 'Smoking 724 Smiley Hoodie', category: 'hoodies', garment: 'M2580', design: 'The smoking 724 smiley brings Local Jagoff attitude to a black pullover. A Western PA statement in black, white and gold.' },
  473985115: { name: 'Smoking 724 Smiley Tee', category: 'tees', garment: 'MC1082', design: 'The smoking 724 smiley represents Western PA on a black tee. Local Jagoff attitude, in black, white and gold.' },
  473987159: { name: '412 Snapback Smiley Hoodie', category: 'hoodies', garment: 'M2580', design: 'A sideways-cap smiley, raised 412 hand and white Local Jagoff lettering meet gold splatter details on the front of this black pullover.' },
  473987719: { name: '412 Smiley Hoodie', category: 'hoodies', garment: 'M2580', design: 'The 412 smiley brings Local Jagoff attitude to a black pullover, with the bold black, white and gold graphic taking center stage.' },
  473990688: { name: 'Smoking 412 Smiley Hoodie', category: 'hoodies', garment: 'M2580', design: 'The smoking 412 smiley brings Pittsburgh attitude to a black pullover. Local Jagoff lettering frames the statement graphic.' },
  473808622: { name: '412 Beanie Smiley Backprint Tee', category: 'tees', garment: 'MC1082', design: 'A gold smiley in a 412 beanie and sunglasses brings the attitude, with a raised hand and Local Jagoff script signed A Pittsburgh Original. A small left-chest print on the front pairs with the full-size graphic on the back. Available in White.' },
  473834484: { name: '412 Snapback Smiley Backprint Tee', category: 'tees', garment: 'MC1082', design: 'A sideways-cap smiley, raised 412 hand and bold white Local Jagoff lettering meet gold splatter details. A small left-chest print keeps the front understated; the large back print makes the statement. Available in Black and White.' },
  473689891: { name: 'Pittsburgh Original Script Tee', garment: 'MC1082', design: 'White Local script sits above a bold gold Jagoff wordmark, outlined in gold with A Pittsburgh Original on a sweeping underline. A clean front graphic on black, with a plain back.' },
  471744647: { name: 'Smoking 412 Smiley Tee', garment: 'MC1082', design: 'Cream varsity lettering frames a melting gold smiley in a Local Jagoff beanie. Pittsburgh in the sunglasses, smoke in the air, and a raised 412 hand on the front.' },
  471744585: { name: '412 Smiley Tee', garment: 'MC1082', design: 'A melting gold smiley wears a Local Jagoff beanie and skyline-reflecting sunglasses, with a raised 412 hand and brush-lettered wordmark on the front.' },
  471950476: { name: 'Official Local Jagoff Tee', garment: 'MC1082', design: 'Stacked gold Local Jagoff lettering, outlined in white, sits between Official Local Jagoff and A Pittsburgh Original gold bars on the front.' },
  471744283: { name: 'Brushstroke Wordmark Tee', garment: 'MC1082', design: 'An angular white Local Jagoff brushstroke wordmark with a sweeping underline stands out against black on the front.' },
  428821578: { name: 'Steel City 412 Crest Zip Hoodie', garment: '18600', design: 'A gold Steel City 412 keystone crest gives this black zip hoodie its Pittsburgh identity.' },
  428851513: { name: 'Sideways 412 Tee', garment: 'MC1082', design: 'Vertical Local Jagoff lettering and a gold 412 turn a familiar mark on its side.' },
  428851608: { name: 'Steel City Shield Tee', garment: 'MC1082', design: 'A Pittsburgh bridge-and-412 shield, with front and back artwork. Local pride from both sides.' },
  428851698: { name: '412 Keystone Crest Tee', garment: 'MC1082', design: 'A gold 412 keystone sits inside a round Steel City crest on black.' },
  428851907: { name: 'Local Jagoff Trucker Cap', design: 'White embroidered Local Jagoff lettering on a black mesh-back trucker cap.' },
  428980566: { name: 'Local Jagoff Trucker Hat', design: 'A gold outlined wordmark frames white Local Jagoff embroidery on a black trucker hat.' },
  428982889: { name: 'Crowned 412 Tee', garment: 'MC1082', design: 'The crowned Local Jagoff keystone and bold 412 mark, in black, white and gold.' },
  428983169: { name: 'Crowned 412 Hoodie', garment: 'M2580', design: 'The crowned 412 keystone takes center stage on this black pullover hoodie.' },
  429536493: { name: 'Pittsburgh 412 Arch Tee', garment: 'MC1082', design: 'Gold arched lettering frames a bold 412, with Pittsburgh spelled out beneath it.' },
  429728777: { name: '412 City Seal Tee', garment: 'MC1082', design: 'A round gold Local Jagoff 412 seal, signed Pittsburgh, PA. Clean lines, unmistakably local.' },
  429821634: { name: 'Wordmark Stamp Tee', garment: 'MC1082', design: 'Distressed white Local Jagoff lettering inside a simple stamp-style frame. Straight to the point.' },
  430964873: { name: 'Crowned 724 Tee', garment: 'MC1082', design: 'A crowned Local Jagoff keystone for the 724, in black, white and gold. Western PA, represented.' },
};
function merchandising(id) {
  const product = PRODUCTS[id];
  if (!product) return null;
  return { ...product, quality: GARMENTS[product.garment] || null };
}
function merchandiseProduct(product) {
  const info = merchandising(product.id);
  if (!info) return product;
  return { ...product, name: info.name,
    ...(info.category ? { category: info.category } : {}),
    variants: product.variants?.map(variant => ({ ...variant,
      name: [product.name, info.name].includes(variant.name)
        ? [variant.color, variant.size].filter(Boolean).join(' / ') || 'Default' : variant.name })),
    description: [info.design, info.quality?.copy, 'Made to order for Local Jagoff.'].filter(Boolean).join(' ') };
}
module.exports = { PRODUCTS, GARMENTS, merchandising, merchandiseProduct };
