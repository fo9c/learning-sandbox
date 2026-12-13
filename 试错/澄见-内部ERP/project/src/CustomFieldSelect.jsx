import React,{useEffect,useRef,useState} from 'react';
import Select from './Select.jsx';

// Custom descriptions stay in the original field so detail, search and export agree.
export default function CustomFieldSelect({field,value='',onChange}){
 const options=field.options.filter(option=>option!=='其他');
 const [custom,setCustom]=useState(()=>value==='其他'||!!value&&!options.includes(value));
 const [text,setText]=useState(()=>value==='其他'?'':value||'');
 const original=useRef(value),input=useRef(null),[focusInput,setFocusInput]=useState(false);
 useEffect(()=>{if(focusInput&&custom){input.current?.focus();setFocusInput(false)}},[focusInput,custom]);
 return <div className="custom-field-select"><Select id={'f-'+field.key} aria-label={field.label} required={field.required} value={custom?'__custom__':value||''} onChange={e=>{
  if(e.target.value==='__custom__'){if(!custom){setCustom(true);setText('');onChange('其他')}setFocusInput(true)}
  else {setCustom(false);onChange(e.target.value)}
 }}><option value="">请选择</option>{options.map(option=><option key={option}>{option}</option>)}<option value="__custom__">其他，请输入</option></Select>
 {custom&&<div className="other-field-input"><label htmlFor={'f-'+field.key+'-other'}>其他{field.label}</label><input ref={input} id={'f-'+field.key+'-other'} aria-label={field.label+'其他内容'} type="text" maxLength={field.maxLength||100} required={original.current!=='其他'} pattern={'.*\\S.*'} placeholder={'请输入'+field.label} value={text} onChange={e=>{setText(e.target.value);onChange(e.target.value||'其他')}}/><small>保存后显示你填写的内容</small></div>}
 </div>;
}
