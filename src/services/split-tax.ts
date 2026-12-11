const cents=(amount:number)=>Math.round((amount+Number.EPSILON)*100);

export function distributeSplitAmount(total:number,count:number):number[]{
  if(count<=0)return[];
  const totalCents=cents(total),base=Math.floor(totalCents/count),remainder=totalCents%count;
  return Array.from({length:count},(_,index)=>(base+(index<remainder?1:0))/100);
}

export type GstShare={baseAmount:number;gstAmount:number;amount:number};
export function lineGstAmount(baseAmount:number,rate:number):number{
  return Math.max(0,Math.round(Math.max(0,cents(baseAmount))*Math.max(0,rate)/100))/100;
}

export function shareFromGstInclusive(grossAmount:number,rate:number):GstShare{
  const grossCents=Math.max(0,cents(grossAmount)),safeRate=Math.max(0,rate),guess=Math.round(grossCents/(1+safeRate/100));
  let baseCents=guess;
  for(let offset=-2;offset<=2;offset++){
    const candidate=Math.max(0,guess+offset),taxCents=Math.round(candidate*safeRate/100);
    if(candidate+taxCents===grossCents){baseCents=candidate;break}
  }
  const gstCents=grossCents-baseCents;
  return{baseAmount:baseCents/100,gstAmount:gstCents/100,amount:grossCents/100};
}

export function allocateGstShares(subtotal:number,rate:number,baseShares:number[]):GstShare[]{
  const subtotalCents=Math.max(0,cents(subtotal)),gstCents=Math.max(0,cents(subtotal*rate/100));let remainingGst=gstCents;
  return baseShares.map((share,index)=>{
    const baseCents=Math.max(0,cents(share));
    const shareGst=index===baseShares.length-1?remainingGst:subtotalCents?Math.min(remainingGst,Math.round(gstCents*baseCents/subtotalCents)):0;
    remainingGst-=shareGst;
    return{baseAmount:baseCents/100,gstAmount:shareGst/100,amount:(baseCents+shareGst)/100};
  });
}
