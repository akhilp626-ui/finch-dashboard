export type OptionGroup='category'|'account'|'accountType'|'txType'|'payment'|'classification'|'currency'|'person'|'merchant';
export type CustomOptions=Partial<Record<OptionGroup,string[]>>;
export async function createCustomOption(current:CustomOptions,group:OptionGroup,rawValue:string,persist:(value:CustomOptions)=>Promise<unknown>):Promise<{options:CustomOptions;value:string}|null>{
  let value=rawValue.trim();
  if(group==='currency'){
    value=value.toUpperCase();
    try{new Intl.NumberFormat('en-IN',{style:'currency',currency:value})}catch{return null}
  }
  if(!value)return null;
  const values=current[group]||[];
  const existing=values.find(option=>option.toLowerCase()===value.toLowerCase());
  if(existing)return{options:current,value:existing};
  const options={...current,[group]:[...values,value]};
  await persist(options);
  return{options,value};
}

export async function renameCustomOption(current:CustomOptions,group:OptionGroup,oldValue:string,rawNewValue:string,persist:(value:CustomOptions)=>Promise<unknown>):Promise<{options:CustomOptions;value:string}|null>{
  let nextValue=rawNewValue.trim();
  if(group==='currency'){
    nextValue=nextValue.toUpperCase();
    try{new Intl.NumberFormat('en-IN',{style:'currency',currency:nextValue})}catch{return null}
  }
  if(!nextValue)return null;
  const values=current[group]||[];
  if(values.some(option=>option!==oldValue&&option.toLowerCase()===nextValue.toLowerCase()))return null;
  const options={...current,[group]:values.map(option=>option===oldValue?nextValue:option)};
  await persist(options);
  return{options,value:nextValue};
}
