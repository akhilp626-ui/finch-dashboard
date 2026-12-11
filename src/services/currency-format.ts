export function formatCurrency(amount:number,currency:string):string{
  return new Intl.NumberFormat('en-IN',{style:'currency',currency,minimumFractionDigits:0,maximumFractionDigits:2}).format(amount||0);
}
