// Only called for documents created by this service, never for arbitrary existing documents.
export async function ensureDocumentPrivacy(api,id){return ensureNewFilePrivacy(api,id,'docx')}
export async function ensureNewFilePrivacy(api,id,type='file'){
 if(!['docx','file'].includes(type))throw Error('文件类型不支持隐私核验');
 const route='/drive/v1/permissions/'+encodeURIComponent(id)+'/public?type='+type;
 const read=async()=>{const result=await api.request(route);return result?.permission_public?.link_share_entity};
 let state=await read();
 if(!state)throw Error('无法读取链接分享状态');
 if(state!=='closed'){
  await api.request(route,{method:'PATCH',body:{link_share_entity:'closed'}});
  state=await read();
 }
 if(state!=='closed')throw Error('链接分享状态未确认关闭');
 return 'closed';
}

// Existing documents are never modified here. An unknown or open sharing state blocks writes.
export async function requireDocumentPrivate(api,id){
 const route='/drive/v1/permissions/'+encodeURIComponent(id)+'/public?type=docx';
 const result=await api.request(route);
 if(result?.permission_public?.link_share_entity!=='closed')throw Error('文档链接分享未关闭或无法核实，请管理员检查；未修改分享设置，也未写入文档');
}
