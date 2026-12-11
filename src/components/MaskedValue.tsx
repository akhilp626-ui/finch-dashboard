import {Eye,EyeOff} from 'lucide-react';

/** Displays a potentially privacy-masked monetary amount with an inline eye reveal toggle when masked. */
export function MaskedValue({
  masked,
  revealed,
  onToggle,
  value,
  label,
  as='span',
  className,
}:{
  masked:boolean;
  revealed:boolean;
  onToggle:()=>void;
  value:string;
  label:string;
  as?:'span'|'strong'|'b';
  className?:string;
}){
  const Tag=as;
  const shown=masked&&!revealed?'******':value;
  if(!masked)return <Tag className={className}>{shown}</Tag>;
  return <span className="masked-amount-field">
    <Tag className={className}>{shown}</Tag>
    <button
      type="button"
      className="eye-toggle-btn"
      aria-label={revealed?`Hide ${label}`:`Show ${label}`}
      title={revealed?'Hide amount':'Show amount'}
      onClick={e=>{e.stopPropagation();onToggle()}}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')e.stopPropagation()}}
    >
      {revealed?<EyeOff size={13} aria-hidden="true"/>:<Eye size={13} aria-hidden="true"/>}
    </button>
  </span>;
}
