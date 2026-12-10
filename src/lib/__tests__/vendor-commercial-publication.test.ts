import {describe,it,expect} from 'vitest';
import {reviewCommercialPublication} from '../vendor-commercial-publication';
const now=new Date('2026-12-10T14:00:00.000Z'),registry=Buffer.from('registry'),ids=new Set(['gtp']);
const price={id:'p',actor:'fixture',at:'2026-12-10T00:00:00.000Z',kind:'price',packageId:'repairs',priceId:'p1',currency:'GHS',amount:10000,modules:['repairs']};
const bytes=(x:unknown)=>Buffer.from(JSON.stringify(x));
const review=(source:unknown,baseline:unknown,reg=registry,ref='review-1')=>reviewCommercialPublication(bytes(source),bytes(baseline),registry,reg,ids,ref,now);
describe('commercial projection publication',()=>{
 it('recognizes an identical empty ledger without fabricating transactions',()=>{expect(review([],[])).toMatchObject({status:'already_current',eventCount:0});});
 it('binds exact bytes, registry, review and append count',()=>{const r=review([price],[]);expect(r).toMatchObject({status:'publication_review',previousCount:0,eventCount:1});expect(r.reviewDigest).not.toBe(review([price],[],registry,'review-2').reviewDigest);});
 it('refuses rollback and divergent historical events',()=>{expect(()=>review([],[price])).toThrow();expect(()=>review([{...price,amount:20000}],[price])).toThrow();});
 it('refuses invalid data, foreign registry and malformed approval reference',()=>{expect(()=>review([price,price],[])).toThrow();expect(()=>review([price],[],Buffer.from('other'))).toThrow();expect(()=>review([price],[],registry,'invalid reference')).toThrow();});
});
