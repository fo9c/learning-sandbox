// These are backward transitions. Forward approval and fulfilment keep their
// existing permission checks; a status correction cannot grant approval.
export function statusOptions(store, policy, module, record) {
 const result={status:record.status,version:record.version,options:[],related:[],notice:''};
 const add=(value,label,description)=>result.options.push({value,label,description});
 const purchasesFor=id=>store.all('purchases').filter(p=>!p.deletedAt&&p.saleId===id&&p.status!=='已取消');
 if(!['quotes','sales'].includes(module))return {...result,notice:'当前模块没有状态恢复操作。'};
 if(!policy.can(module,'edit'))return {...result,notice:'当前账号没有修改该单据的权限。'};
 if(module==='quotes'){
  const orders=store.all('sales').filter(s=>!s.deletedAt&&!s.conversionVoidedAt&&(s.quoteId===record.id||s.id===record.saleId));
  result.related=orders.filter(s=>policy.visible('sales',s)).map(s=>({module:'sales',id:s.id,status:s.status,version:s.version}));
  if(record.status==='已转单'){
   if(orders.length!==1)return {...result,notice:orders.length?'报价关联了多张销售订单，请先核对关联关系，暂不能一键撤销。':'没有找到转单产生的销售订单，请先核对关联关系。'};
   const order=orders[0];
   if(!policy.visible('sales',order)||!policy.can('sales','edit'))return {...result,notice:'撤销转单需要同时具有该销售订单的查看和编辑权限。'};
   if(order.quoteId!==record.id||order.customerId!==record.customerId||(record.saleId&&record.saleId!==order.id))return {...result,notice:'报价与销售订单的关联信息不一致，请先核对，暂不能一键撤销。'};
   if(purchasesFor(order.id).length)return {...result,notice:'关联销售订单还有未取消的采购记录，请先处理这些采购单，再撤销转单。'};
   if(!['待确认','已取消'].includes(order.status))return {...result,notice:'关联销售订单已进入后续业务，请先打开订单，在“修改状态”中退回待确认，再撤销转单。'};
   const target=record.approvedBy?(['已审批','已发送'].includes(record.statusBeforeConversion)?record.statusBeforeConversion:'已审批'):'草稿';
   add('undo-conversion',`撤销转单，恢复为${target}`,`报价恢复为${target}；关联销售订单同时标记为已取消并保留历史，该旧订单不能再次启用。之后可以重新转单。`);
   return {...result,restoredStatus:target};
  }
  if(record.status==='草稿')return {...result,notice:'当前已经是草稿，可直接编辑资料或提交审批。'};
  if(orders.some(s=>s.status!=='已取消'))return {...result,notice:'当前报价仍有关联的有效销售订单，请先处理关联订单，再退回草稿。'};
  if(['待审批','已审批','已发送','已作废'].includes(record.status))add('草稿',record.status==='已作废'?'恢复为草稿':'退回草稿重新编辑','保留报价内容，清除本次审批和作废状态；修改后需要重新提交审批。');
 }else{
  if(record.conversionVoidedAt)return {...result,notice:'该订单已随报价撤销转单而取消。请从原报价重新转单，避免重复订单。'};
  if(record.quoteId){const quote=store.get('quotes',record.quoteId);if(quote&&!quote.deletedAt&&policy.visible('quotes',quote))result.related.push({module:'quotes',id:quote.id,status:quote.status,version:quote.version});}
  if(record.status==='待确认')return {...result,notice:'当前已经是待确认，可直接编辑资料或确认订单。'};
  if(record.status==='已取消'&&record.source==='报价单转入'){
   const quote=store.get('quotes',record.quoteId);
   if(!quote||quote.deletedAt||quote.status!=='已转单'||quote.saleId!==record.id)return {...result,notice:'来源报价已不再指向这张订单，请从原报价处理，避免重新启用旧转单。'};
  }
  const hasPurchases=purchasesFor(record.id).length>0;
  if(['已确认','采购中','部分发货','已完成','已取消'].includes(record.status)&&!hasPurchases)add('待确认','恢复为待确认，重新编辑','保留订单内容和附件，退回待确认后可编辑资料，再按实际情况推进状态。');
  if(['采购中','部分发货','已完成'].includes(record.status))add('已确认','恢复为已确认','清除完成标记，重新处理该订单；关联采购记录保持原状。');
  if(record.status==='已完成')add('部分发货','恢复为部分发货','清除完成标记，继续记录剩余交付；保留已有订单及关联资料。');
  if(record.status==='已取消'&&hasPurchases)add('已确认','恢复为已确认','已有采购记录，恢复为已确认继续处理；暂不能退回可编辑的待确认状态。');
  if(hasPurchases)result.notice='已有未取消的采购记录，不能退回待确认。可用的恢复操作见下方；采购记录不会自动改变。';
 }
 if(!result.options.length&&!result.notice)result.notice='当前状态没有可用的恢复操作。';
 return result;
}
