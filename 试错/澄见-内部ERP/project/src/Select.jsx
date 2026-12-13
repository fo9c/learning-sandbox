import React, {Children, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Check, ChevronDown, Search} from 'lucide-react';

const textOf = children => Children.toArray(children).map(child => isValidElement(child) ? textOf(child.props.children) : String(child)).join('');

// Keep the existing controlled value/onChange contract for every business form.
export default function Select({children, value, onChange, id, name, required, disabled, className = '', leading, placeholder = '请选择', ...aria}) {
  const generatedId = useId();
  const controlId = id || `select-${generatedId}`;
  const listId = `${controlId}-list`;
  const trigger = useRef(null), panel = useRef(null), search = useRef(null);
  const [open, setOpen] = useState(false), [query, setQuery] = useState('');
  const [active, setActive] = useState(-1), [position, setPosition] = useState(null);
  const [invalid, setInvalid] = useState(false), [label, setLabel] = useState('选择选项');
  const options = useMemo(() => Children.toArray(children).filter(isValidElement).map(child => ({
    value: String(child.props.value ?? textOf(child.props.children)),
    label: textOf(child.props.children), disabled: !!child.props.disabled,
  })), [children]);
  const currentValue = String(value ?? options[0]?.value ?? '');
  const selected = options.find(option => option.value === currentValue);
  const searchable = options.length > 7;
  const filtered = options.filter(option => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const activeOption = filtered[active];
  const activeId = open && activeOption ? `${listId}-${options.indexOf(activeOption)}` : undefined;

  useLayoutEffect(() => {
    const text = aria['aria-label'] || [...(trigger.current?.labels || [])].map(el => el.textContent).join(' ').replace(/\*/g, '').trim();
    setLabel(text || placeholder);
  }, [aria['aria-label'], placeholder]);

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({preventScroll: true});
  }
  function show(edge) {
    if (disabled) return;
    document.dispatchEvent(new CustomEvent('chengjian:select-open', {detail: controlId}));
    setQuery('');
    setPosition(null);
    const index = edge === 'last' ? options.findLastIndex(o => !o.disabled) : options.findIndex(o => o.value === currentValue && !o.disabled);
    setActive(index < 0 ? options.findIndex(o => !o.disabled) : index);
    setOpen(true);
  }
  function choose(option) {
    if (!option || option.disabled) return;
    setInvalid(!!required && option.value === '');
    onChange?.({target: {value: option.value, name, id: controlId}, currentTarget: {value: option.value, name, id: controlId}});
    close(true);
  }
  function move(direction) {
    if (!filtered.length) return;
    let index = active;
    for (let i = 0; i < filtered.length; i++) {
      index = (index + direction + filtered.length) % filtered.length;
      if (!filtered[index].disabled) { setActive(index); break; }
    }
  }
  function onKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) show(event.key === 'ArrowUp' ? 'last' : undefined);
      else move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (open && (event.key === 'Home' || event.key === 'End') && event.target !== search.current) {
      event.preventDefault();
      setActive(event.key === 'Home' ? filtered.findIndex(o => !o.disabled) : filtered.findLastIndex(o => !o.disabled));
    } else if (event.key === 'Enter' || (event.key === ' ' && event.target !== search.current)) {
      event.preventDefault();
      if (open) choose(activeOption); else show();
    } else if (open && event.target !== search.current && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const index = filtered.findIndex(o => !o.disabled && o.label.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()));
      if (index >= 0) setActive(index);
    }
  }

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const viewport = window.visualViewport;
      const leftEdge = viewport?.offsetLeft || 0, topEdge = viewport?.offsetTop || 0;
      const vw = viewport?.width || window.innerWidth, vh = viewport?.height || window.innerHeight;
      const bottomEdge = topEdge + vh, gap = 6, margin = 12;
      if (rect.bottom < topEdge || rect.top > bottomEdge) { setOpen(false); return; }
      const desired = Math.min(320, Math.max(1, filtered.length) * (window.matchMedia('(max-width:680px)').matches ? 44 : 40) + 14 + (searchable ? 50 : 0));
      const below = Math.max(0, bottomEdge - rect.bottom - margin - gap);
      const above = Math.max(0, rect.top - topEdge - margin - gap);
      const upward = below < desired && above > below;
      const height = Math.min(desired, upward ? above : below);
      const width = Math.min(Math.max(rect.width, 200), vw - margin * 2);
      setPosition({left: Math.max(leftEdge + margin, Math.min(rect.left, leftEdge + vw - width - margin)),
        top: upward ? Math.max(topEdge + margin, rect.top - height - gap) : rect.bottom + gap,
        width, maxHeight: height, direction: upward ? 'up' : 'down'});
    }
    place();
    const onScroll = event => { if (!panel.current?.contains(event.target)) place(); };
    window.addEventListener('resize', place);
    document.addEventListener('scroll', onScroll, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    const observer = new ResizeObserver(place);
    observer.observe(trigger.current);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', onScroll, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      observer.disconnect();
    };
  }, [open, filtered.length, searchable]);

  useEffect(() => {
    if (!open) return;
    if (searchable) search.current?.focus({preventScroll: true});
    function outside(event) {
      if (!trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) close();
    }
    function keyboard(event) {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        // Escape dismisses this menu before an enclosing modal can receive it.
        event.stopImmediatePropagation();
        close(true);
      } else if (event.key === 'Tab') {
        trigger.current?.focus({preventScroll: true});
        close();
      }
    }
    const anotherOpened = event => { if (event.detail !== controlId) close(); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', keyboard, true);
    document.addEventListener('chengjian:select-open', anotherOpened);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', keyboard, true);
      document.removeEventListener('chengjian:select-open', anotherOpened);
    };
  }, [open, searchable, controlId]);

  useEffect(() => {
    if (!open || !activeId) return;
    const list = panel.current?.querySelector('[role="listbox"]');
    const option = document.getElementById(activeId);
    if (!list || !option) return;
    const delta = option.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (delta < 0) list.scrollTop += delta;
    else if (delta + option.offsetHeight > list.clientHeight) list.scrollTop += delta + option.offsetHeight - list.clientHeight;
  }, [activeId, open, position?.maxHeight]);

  return <span className={`custom-select ${className} ${open ? 'is-open' : ''}`}>
    <button {...aria} id={controlId} ref={trigger} type="button" role="combobox" className="select-trigger"
      aria-expanded={open} aria-controls={open ? listId : undefined} aria-haspopup="listbox"
      aria-required={required || undefined} aria-invalid={invalid || aria['aria-invalid'] || undefined}
      aria-describedby={invalid ? `${controlId}-error` : aria['aria-describedby']}
      aria-activedescendant={!searchable ? activeId : undefined} disabled={disabled}
      onClick={() => open ? close() : show()} onKeyDown={onKeyDown}>
      {leading}<span className="select-value">{selected?.label || placeholder}</span><ChevronDown className="select-chevron" size={15}/>
    </button>
    {(required || name) && <input className="select-validation" tabIndex={-1} aria-hidden="true" name={name}
      required={required} disabled={disabled} value={selected ? currentValue : ''} onChange={() => {}}
      onInvalid={event => {
        event.preventDefault(); setInvalid(true);
        if (event.target.form?.querySelector(':invalid') === event.target) { trigger.current?.focus(); show(); }
      }}/> }
    {invalid && <span id={`${controlId}-error`} className="select-error">请选择一项</span>}
    {open && createPortal(<div ref={panel} className="select-menu" data-direction={position?.direction}
      style={position ? {left: position.left, top: position.top, width: position.width, maxHeight: position.maxHeight} : {visibility: 'hidden'}}
      onKeyDown={onKeyDown} onClick={event => event.stopPropagation()}>
      {searchable && <div className="select-search"><Search size={15}/><input ref={search}
        role="combobox" aria-label={`搜索${label}`} aria-expanded="true" aria-controls={listId}
        aria-autocomplete="list" aria-activedescendant={activeId} placeholder="搜索选项…" autoComplete="off"
        value={query} onChange={event => {
          setQuery(event.target.value);
          const next = options.filter(option => option.label.toLocaleLowerCase().includes(event.target.value.trim().toLocaleLowerCase()));
          setActive(next.findIndex(option => !option.disabled));
        }}/></div>}
      <div id={listId} role="listbox" aria-label={label} className="select-options">
        {filtered.map((option, index) => <div key={option.value} id={`${listId}-${options.indexOf(option)}`}
          role="option" aria-selected={option.value === currentValue} aria-disabled={option.disabled || undefined}
          className={`select-option ${index === active ? 'is-active' : ''}`}
          onPointerMove={event => { if (event.pointerType === 'mouse' && !option.disabled) setActive(index); }}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>
          <span>{option.label}</span>{option.value === currentValue && <Check size={15}/>}</div>)}
        {!filtered.length && <div className="select-empty" role="status">没有匹配的选项</div>}
      </div>
    </div>, document.body)}
  </span>;
}
