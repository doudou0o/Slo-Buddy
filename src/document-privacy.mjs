// Only called for documents created by this service, never for arbitrary existing documents.
export async function ensureDocumentPrivacy(api,id){
 const route='/drive/v1/permissions/'+encodeURIComponent(id)+'/public?type=docx';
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
