// PA-only retail rules. Research documents are not runtime inputs.
const version='pa-retail-2026-09-30-v2';
const sources={
  clothing:{title:'Ordinary clothing',url:'https://www.pacodeandbulletin.gov/secure/pacode/data/061/chapter53/s53.1.html'},
  property:{title:'PA Tax Reform Code, Article II',url:'https://www.legis.state.pa.us/WU01/LI/LI/US/HTM/1971/0/0002.002.000..HTM'},
  destination:{title:'PA local sales tax',url:'https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/sales-use-and-hotel-occupancy-tax/local-sales-tax'},
  brackets:{title:'REV-717 bracket tables',url:'https://www.pa.gov/content/dam/copapwp-pagov/en/revenue/documents/formsandpublications/formsforbusinesses/sut/documents/rev-717.pdf'},
  shipping:{title:'PA delivery charges',url:'https://www.pacodeandbulletin.gov/secure/pacode/data/061/chapter54/s54.1.html'},
  mixedShipping:{title:'PA shipping allocation, Answer 214',url:'https://revenue-pa.custhelp.com/app/answers/detail/a_id/214'},
  discounts:{title:'PA purchase price',url:'https://www.pacodeandbulletin.gov/secure/pacode/data/061/chapter33/s33.2.html'},
  refunds:{title:'PA cancellations and returns',url:'https://www.pacodeandbulletin.gov/secure/pacode/data/061/chapter33/s33.3.html'}
};
module.exports={version,sources};
